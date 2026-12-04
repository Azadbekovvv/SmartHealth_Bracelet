
import asyncio
import os
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.ai_provider import (
    GeminiText,
    GeminiWithFallback,
    LocalOllama,
    ProviderQuota,
    ProviderUnavailable,
    demo_enabled,
    gemini_demo,
    private_provider,
)
from backend.models import (
    AssistantChat,
    AssistantMessage,
    User,
    utc_now,
)
from backend.routers.settings import read_preferences
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.security import get_current_user


router = APIRouter(
    prefix="/assistant",
    tags=["AI Assistant"],
)

Language = Literal["ru", "kk", "en"]


ANSWERS = {
    "ru": {
        "heart_rate": (
            "Пульс показывает, сколько раз в минуту бьётся сердце. "
            "Нагрузка, отдых и другие факторы могут менять показания. "
            "Проверяй тенденцию в одинаковых условиях."
        ),
        "spo2": (
            "SpO₂ — оценка насыщения крови кислородом. "
            "Движение и посадка браслета могут влиять на показания. "
            "По одному значению с браслета нельзя поставить диагноз."
        ),
        "steps": (
            "Цель по шагам помогает замечать регулярность движения. "
            "Начни с небольших прогулок в удобном темпе и повышай "
            "нагрузку постепенно, если чувствуешь себя хорошо."
        ),
        "air": (
            "AQI — индекс качества наружного воздуха. "
            "Индекс зависит от местоположения и времени. "
            "При высоком индексе сверяйся с рекомендациями местных служб."
        ),
        "help": (
            "Я могу объяснить пульс, шаги и AQI. "
            "Я не ставлю диагнозы и не назначаю лечение. "
            "При внезапных тяжёлых симптомах обратись "
            "в местную экстренную службу."
        ),
    },
    "kk": {
        "heart_rate": (
            "Пульс жүректің бір минутта қанша рет соғатынын көрсетеді. "
            "Қозғалыс пен демалыс көрсеткішті өзгертуі мүмкін. "
            "Өзгерісті бірдей жағдайда бақыла."
        ),
        "spo2": (
            "SpO₂ — қандағы оттегімен қанығу деңгейінің бағасы. "
            "Қимыл мен білезіктің орналасуы нәтижеге әсер етуі мүмкін. "
            "Бір көрсеткіш диагноз қоюға жеткіліксіз."
        ),
        "steps": (
            "Қадам мақсаты жүйелі қозғалысты бақылауға көмектеседі. "
            "Өзіңе ыңғайлы қарқынмен қысқа серуеннен бастап, "
            "жүктемені біртіндеп арттыр."
        ),
        "air": (
            "AQI — сыртқы ауа сапасының индексі. "
            "Ол орын мен уақытқа байланысты. "
            "Индекс жоғары болса, жергілікті қызметтер "
            "ұсынған нұсқауларды тексер."
        ),
        "help": (
            "Пульс, қадамдар және AQI туралы түсіндіре аламын. "
            "Диагноз қоймаймын және ем тағайындамаймын. "
            "Кенет ауыр белгілер пайда болса, "
            "жергілікті жедел қызметке хабарлас."
        ),
    },
    "en": {
        "heart_rate": (
            "Heart rate is how many times your heart beats in a minute. "
            "Activity and rest can affect the reading. "
            "Compare trends under similar conditions."
        ),
        "spo2": (
            "SpO₂ estimates blood oxygen saturation. "
            "Motion and how the bracelet fits can affect the reading. "
            "A bracelet reading alone cannot diagnose a condition."
        ),
        "steps": (
            "A daily step goal can help you track regular movement. "
            "Start with short walks at a comfortable pace "
            "and build up gradually if you feel well."
        ),
        "air": (
            "AQI describes outdoor air quality. "
            "It varies by location and time. "
            "Check local public health guidance when readings are high."
        ),
        "help": (
            "I can explain heart rate, steps, and AQI. "
            "I can't diagnose or prescribe treatment. "
            "If you have sudden severe symptoms, "
            "contact your local emergency service."
        ),
    },
}


TOPIC_WORDS = {
    "help": (
        "диагноз",
        "лекар",
        "болит",
        "препарат",
        "дәрі",
        "ауырып",
        "symptom",
        "medication",
        "prescribe",
        "can't breathe",
        "pain",
    ),
    "spo2": (
        "spo2",
        "spo₂",
        "сатурац",
        "оттегі",
        "oxygen",
    ),
    "heart_rate": (
        "пульс",
        "сердц",
        "жүрек",
        "heart rate",
        "pulse",
    ),
    "steps": (
        "шаг",
        "қадам",
        "step",
        "walk",
        "activity",
        "активност",
    ),
    "air": (
        "воздух",
        "ауа",
        "aqi",
        "air quality",
        "pm2",
    ),
}


class AskRequest(BaseModel):
    text: str = Field(
        min_length=1,
        max_length=600,
    )
    language: Language = "ru"
    cloud_consent: bool = False
    generate: bool = False
    after_id: int | None = Field(default=None, ge=1)


class ChatMessage(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: str
    text: str


class AnswerResponse(BaseModel):
    messages: list[ChatMessage]
    mode: Literal[
        "local_model",
        "reference",
        "local_text",
        "cloud_text",
    ]


def classify(
    text: str,
) -> tuple[str, Literal["local_model", "reference"]]:

    lowered = text.lower()

    if any(
        word in lowered
        for word in TOPIC_WORDS["help"]
    ):
        return "help", "reference"

    candidates = [
        topic
        for topic in ("spo2", "heart_rate", "steps", "air")
        if any(
            word in lowered
            for word in TOPIC_WORDS[topic]
        )
    ]

    model = os.getenv(
        "ASSISTANT_LOCAL_MODEL", ""
    ).strip()

    if model and candidates:
        try:
            with httpx.Client(
                timeout=10,
                trust_env=False,
                follow_redirects=False,
            ) as client:

                result = client.post(
                    "http://127.0.0.1:11434/api/chat",
                    json={
                        "model": model,
                        "stream": False,
                        "messages": [
                            {
                                "role": "system",
                                "content": (
                                    "Classify the message. "
                                    "Return exactly one word: "
                                    "heart_rate, spo2, steps, air, help. "
                                    "Use help for symptoms, diagnosis, "
                                    "treatment or anything outside "
                                    "the four educational topics."
                                ),
                            },
                            {
                                "role": "user",
                                "content": (
                                    "Choose one of these topics: "
                                    + ", ".join(candidates)
                                ),
                            },
                        ],
                        "options": {
                            "num_predict": 16
                        },
                    },
                )

                result.raise_for_status()

                topic = (
                    result.json()["message"]["content"]
                    .strip()
                )

                if topic in candidates or topic == "help":
                    return topic, "local_model"

        except (
            httpx.HTTPError,
            KeyError,
            TypeError,
            ValueError,
            AttributeError,
        ):
            pass

    return (
        candidates[0] if candidates else "help",
        "reference",
    )


@router.get(
    "/messages",
    response_model=list[ChatMessage],
)
def history(
    limit: int = Query(
        default=50,
        ge=1,
        le=100,
    ),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(AssistantMessage)
        .where(
            AssistantMessage.user_id == user.id,
            AssistantMessage.chat_id.is_(None),
        )
        .order_by(AssistantMessage.id.desc())
        .limit(limit)
    ).all()

    return list(reversed(rows))


@router.post(
    "/messages",
    response_model=AnswerResponse,
    status_code=201,
)
def ask(
    data: AskRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_rate_limit(
        "assistant_ip",
        get_client_ip(request),
        limit=90,
        window_seconds=3600,
    )

    check_rate_limit(
        "assistant_user",
        str(user.id),
        limit=30,
        window_seconds=3600,
    )

    topic, mode = classify(data.text)

    outgoing = AssistantMessage(
        user_id=user.id,
        role="user",
        text=data.text,
    )

    incoming = AssistantMessage(
        user_id=user.id,
        role="assistant",
        text=ANSWERS[data.language][topic],
    )

    db.add_all([outgoing, incoming])
    db.commit()

    return AnswerResponse(
        messages=[
            ChatMessage.model_validate(outgoing),
            ChatMessage.model_validate(incoming),
        ],
        mode=mode,
    )


class ChatTitle(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    title: str = Field(
        min_length=1,
        max_length=100,
    )


class ChatDetails(ChatTitle):
    model_config = ConfigDict(from_attributes=True)

    id: int


class LiveDemo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    topic: Literal["study", "focus", "code"]
    language: Language
    consent: Literal[True]


def owned_chat(
    db: Session,
    user_id: int,
    chat_id: int,
    *,
    lock: bool = False,
) -> AssistantChat:

    query = select(AssistantChat).where(
        AssistantChat.id == chat_id,
        AssistantChat.user_id == user_id,
    )

    chat = db.scalar(
        query.with_for_update()
        if lock
        else query
    )

    if chat is None:
        raise HTTPException(
            404,
            "Чат не найден.",
        )

    return chat


def chat_messages(owner: int, chat: int):
    return select(AssistantMessage).where(
        AssistantMessage.user_id == owner,
        AssistantMessage.chat_id == chat,
    )


@router.get("/capabilities")
def capabilities(
    _user: User = Depends(get_current_user),
):
    provider = private_provider()

    return {
        "private_text": isinstance(provider, LocalOllama),
        "cloud_text": isinstance(
            provider,
            (GeminiText, GeminiWithFallback),
        ),
        "gemini_demo": demo_enabled(),
    }


@router.get(
    "/chats",
    response_model=list[ChatDetails],
)
def list_chats(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(AssistantChat)
        .where(
            AssistantChat.user_id == user.id,
        )
        .order_by(
            AssistantChat.updated_at.desc(),
            AssistantChat.id.desc(),
        )
    ).all()


@router.post(
    "/chats",
    status_code=201,
    response_model=ChatDetails,
)
def add_chat(
    data: ChatTitle,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_rate_limit(
        "chat_create",
        str(user.id),
        20,
        60,
    )

    db.get(
        User,
        user.id,
        with_for_update=True,
        populate_existing=True,
    )

    count = db.scalar(
        select(func.count())
        .select_from(AssistantChat)
        .where(
            AssistantChat.user_id == user.id,
        )
    )

    if count >= 200:
        raise HTTPException(
            409,
            "Достигнут предел чатов.",
        )

    chat = AssistantChat(
        user_id=user.id,
        title=data.title,
    )

    db.add(chat)
    db.commit()

    return chat


@router.patch(
    "/chats/{chat_id}",
    response_model=ChatDetails,
)
def rename_chat(
    chat_id: int,
    data: ChatTitle,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_rate_limit(
        "chat_edit",
        str(user.id),
        30,
        60,
    )

    chat = owned_chat(
        db,
        user.id,
        chat_id,
        lock=True,
    )

    chat.title = data.title
    db.commit()

    return chat


@router.delete(
    "/chats/{chat_id}",
    status_code=204,
)
def delete_chat(
    chat_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_rate_limit(
        "chat_edit",
        str(user.id),
        30,
        60,
    )

    db.delete(
        owned_chat(
            db,
            user.id,
            chat_id,
            lock=True,
        )
    )

    db.commit()


@router.get(
    "/chats/{chat_id}/messages",
    response_model=list[ChatMessage],
)
def thread_messages(
    chat_id: int,
    offset: int = Query(
        0,
        ge=0,
        le=50000,
    ),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    owned_chat(
        db,
        user.id,
        chat_id,
    )

    rows = db.scalars(
        chat_messages(user.id, chat_id)
        .order_by(AssistantMessage.id.desc())
        .offset(offset)
        .limit(50)
    ).all()

    return list(reversed(rows))


def provider_error(error: Exception) -> HTTPException:
    if isinstance(error, ProviderQuota):
        return HTTPException(
            429,
            "Квота помощника исчерпана. Попробуй позже.",
            headers={
                "Retry-After": "60"
            },
        )

    return HTTPException(
        503,
        "Модель недоступна. Попробуй ещё раз позже.",
    )


LOCAL_SLOTS = asyncio.Semaphore(2)


@router.post(
    "/chats/{chat_id}/messages",
    status_code=201,
    response_model=AnswerResponse,
)
async def reply_to_chat(
    chat_id: int,
    data: AskRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    owner = user.id

    owned_chat(
        db,
        owner,
        chat_id,
    )

    check_rate_limit(
        "chat_message",
        str(owner),
        8,
        60,
    )

    check_rate_limit(
        "chat_network",
        get_client_ip(request),
        45,
        60,
    )

    recent = db.scalars(
        chat_messages(owner, chat_id)
        .order_by(AssistantMessage.id.desc())
        .limit(6)
    ).all()

    last_id = (
        recent[0].id
        if recent
        else None
    )

    context = [
        {
            "role": item.role,
            "content": item.text[:1200],
        }
        for item in reversed(recent)
    ]

    context.append({
        "role": "user",
        "content": data.text,
    })

    if "after_id" in data.model_fields_set and data.after_id != last_id:
        raise HTTPException(409, "История чата изменилась. Обнови её перед отправкой.")
    language = data.language if "language" in data.model_fields_set else read_preferences(db, owner).language
    db.rollback()

    provider = private_provider()

    cloud = isinstance(
        provider,
        (GeminiText, GeminiWithFallback),
    )

    if cloud and not data.cloud_consent:
        raise HTTPException(
            status_code=403,
            detail="Для использования Gemini разрешите отправку сообщений Google.",
        )
    if provider is None and data.generate:
        raise HTTPException(503, "AI-модель недоступна. История и черновик сохранены в приложении.")

    if provider:
        try:
            if LOCAL_SLOTS.locked():
                raise ProviderQuota

            async with LOCAL_SLOTS:
                pending = asyncio.create_task(
                    provider.answer(
                        context,
                        language,
                    )
                )

                try:
                    while not pending.done():
                        if await request.is_disconnected():
                            raise HTTPException(
                                499,
                                "Генерация отменена.",
                            )

                        await asyncio.wait(
                            (pending,),
                            timeout=0.25,
                        )

                    text = pending.result()

                finally:
                    if not pending.done():
                        pending.cancel()
                        await asyncio.gather(
                            pending,
                            return_exceptions=True,
                        )

        except (
            ProviderQuota,
            ProviderUnavailable,
        ) as error:
            raise provider_error(error) from None

        mode = (
            "cloud_text"
            if cloud
            else "local_text"
        )

    else:
        topic, mode = classify(data.text)
        text = ANSWERS[language][topic]

    if await request.is_disconnected():
        raise HTTPException(
            499,
            "Генерация отменена.",
        )

    chat = owned_chat(
        db,
        owner,
        chat_id,
        lock=True,
    )

    last = db.scalar(
        chat_messages(owner, chat_id)
        .with_only_columns(AssistantMessage.id)
        .order_by(AssistantMessage.id.desc())
        .limit(1)
    )

    if last != last_id:
        raise HTTPException(
            409,
            (
                "В чате появились новые сообщения. "
                "Обнови историю и повтори."
            ),
        )

    outgoing = AssistantMessage(
        user_id=owner,
        chat_id=chat.id,
        role="user",
        text=data.text,
    )

    incoming = AssistantMessage(
        user_id=owner,
        chat_id=chat.id,
        role="assistant",
        text=text,
    )

    chat.updated_at = utc_now()

    db.add_all([
        outgoing,
        incoming,
    ])

    db.commit()

    return AnswerResponse(
        messages=[
            ChatMessage.model_validate(outgoing),
            ChatMessage.model_validate(incoming),
        ],
        mode=mode,
    )


@router.post("/gemini-demo")
async def try_gemini(
    data: LiveDemo,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not demo_enabled():
        raise HTTPException(
            503,
            "Тест Gemini не настроен.",
        )

    check_rate_limit(
        "gemini_demo_user",
        str(user.id),
        3,
        60,
    )

    check_rate_limit(
        "gemini_demo_project",
        "project",
        10,
        60,
    )

    db.rollback()

    try:
        return {
            "text": await gemini_demo(
                data.topic,
                data.language,
            ),
            "model": "gemini-3.8-live",
        }

    except (
        ProviderQuota,
        ProviderUnavailable,
    ) as error:
        raise provider_error(error) from None
