import os
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import AssistantMessage, User
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.security import get_current_user


router = APIRouter(prefix="/assistant", tags=["AI Assistant"])
Language = Literal["ru", "kk", "en"]
ANSWERS = {
    "ru": {
        "heart_rate": "Пульс показывает, сколько раз в минуту бьётся сердце. Нагрузка, отдых и другие факторы могут менять показания. Проверяй тенденцию в одинаковых условиях.",
        "spo2": "SpO₂ — оценка насыщения крови кислородом. Движение и посадка браслета могут влиять на показания. По одному значению с браслета нельзя поставить диагноз.",
        "steps": "Цель по шагам помогает замечать регулярность движения. Начни с небольших прогулок в удобном темпе и повышай нагрузку постепенно, если чувствуешь себя хорошо.",
        "air": "AQI — индекс качества наружного воздуха. Индекс зависит от местоположения и времени. При высоком индексе сверяйся с рекомендациями местных служб.",
        "help": "Я могу объяснить пульс, SpO₂, шаги и AQI. Я не ставлю диагнозы и не назначаю лечение. При внезапных тяжёлых симптомах обратись в местную экстренную службу.",
    },
    "kk": {
        "heart_rate": "Пульс жүректің бір минутта қанша рет соғатынын көрсетеді. Қозғалыс пен демалыс көрсеткішті өзгертуі мүмкін. Өзгерісті бірдей жағдайда бақыла.",
        "spo2": "SpO₂ — қандағы оттегімен қанығу деңгейінің бағасы. Қимыл мен білезіктің орналасуы нәтижеге әсер етуі мүмкін. Бір көрсеткіш диагноз қоюға жеткіліксіз.",
        "steps": "Қадам мақсаты жүйелі қозғалысты бақылауға көмектеседі. Өзіңе ыңғайлы қарқынмен қысқа серуеннен бастап, жүктемені біртіндеп арттыр.",
        "air": "AQI — сыртқы ауа сапасының индексі. Ол орын мен уақытқа байланысты. Индекс жоғары болса, жергілікті қызметтер ұсынған нұсқауларды тексер.",
        "help": "Пульс, SpO₂, қадамдар және AQI туралы түсіндіре аламын. Диагноз қоймаймын және ем тағайындамаймын. Кенет ауыр белгілер пайда болса, жергілікті жедел қызметке хабарлас.",
    },
    "en": {
        "heart_rate": "Heart rate is how many times your heart beats in a minute. Activity and rest can affect the reading. Compare trends under similar conditions.",
        "spo2": "SpO₂ estimates blood oxygen saturation. Motion and how the bracelet fits can affect the reading. A bracelet reading alone cannot diagnose a condition.",
        "steps": "A daily step goal can help you track regular movement. Start with short walks at a comfortable pace and build up gradually if you feel well.",
        "air": "AQI describes outdoor air quality. It varies by location and time. Check local public health guidance when readings are high.",
        "help": "I can explain heart rate, SpO₂, steps, and AQI. I can't diagnose or prescribe treatment. If you have sudden severe symptoms, contact your local emergency service.",
    },
}
TOPIC_WORDS = {
    "help": ("диагноз", "лекар", "болит", "препарат", "дәрі", "ауырып", "symptom", "medication", "prescribe", "can't breathe", "pain"),
    "spo2": ("spo2", "spo₂", "сатурац", "оттегі", "oxygen"),
    "heart_rate": ("пульс", "сердц", "жүрек", "heart rate", "pulse"),
    "steps": ("шаг", "қадам", "step", "walk", "activity", "активност"),
    "air": ("воздух", "ауа", "aqi", "air quality", "pm2"),
}


class AskRequest(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    language: Language = "ru"


class ChatMessage(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    role: str
    text: str


class AnswerResponse(BaseModel):
    messages: list[ChatMessage]
    mode: Literal["local_model", "reference"]


def classify(text: str) -> tuple[str, Literal["local_model", "reference"]]:
    lowered = text.lower()
    if any(word in lowered for word in TOPIC_WORDS["help"]):
        return "help", "reference"
    candidates = [topic for topic in ("spo2", "heart_rate", "steps", "air")
                  if any(word in lowered for word in TOPIC_WORDS[topic])]
    model = os.getenv("ASSISTANT_LOCAL_MODEL", "").strip()
    if model and candidates:
        try:
            with httpx.Client(timeout=10, trust_env=False, follow_redirects=False) as client:
                result = client.post("http://127.0.0.1:11434/api/chat", json={
                    "model": model,
                    "stream": False,
                    "messages": [
                        {"role": "system", "content": "Classify the message. Return exactly one word: heart_rate, spo2, steps, air, help. Use help for symptoms, diagnosis, treatment or anything outside the four educational topics."},
                        {"role": "user", "content": "Choose one of these topics: " + ", ".join(candidates)},
                    ],
                    "options": {"num_predict": 16},
                })
                result.raise_for_status()
                topic = result.json()["message"]["content"].strip()
                if topic in candidates or topic == "help":
                    return topic, "local_model"
        except (httpx.HTTPError, KeyError, TypeError, ValueError, AttributeError):
            pass
    return (candidates[0] if candidates else "help"), "reference"


@router.get("/messages", response_model=list[ChatMessage])
def history(
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    rows = db.scalars(select(AssistantMessage).where(
        AssistantMessage.user_id == user.id,
    ).order_by(AssistantMessage.id.desc()).limit(limit)).all()
    return list(reversed(rows))


@router.post("/messages", response_model=AnswerResponse, status_code=201)
def ask(data: AskRequest, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_rate_limit("assistant_ip", get_client_ip(request), limit=90, window_seconds=3600)
    check_rate_limit("assistant_user", str(user.id), limit=30, window_seconds=3600)
    topic, mode = classify(data.text)
    outgoing = AssistantMessage(user_id=user.id, role="user", text=data.text)
    incoming = AssistantMessage(user_id=user.id, role="assistant", text=ANSWERS[data.language][topic])
    db.add_all([outgoing, incoming])
    db.commit()
    return AnswerResponse(messages=[ChatMessage.model_validate(outgoing), ChatMessage.model_validate(incoming)], mode=mode)
