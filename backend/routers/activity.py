from datetime import date, datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.event_notifications import add_notification
from backend.models import ActivityDay, User
from backend.security import get_current_user


router = APIRouter(prefix="/activity", tags=["Активность"])


class StepSettings(BaseModel):
    daily_goal: int = Field(ge=1, le=100_000)
    time_zone: str = Field(max_length=100)

    @field_validator("time_zone")
    @classmethod
    def valid_time_zone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Укажите часовой пояс IANA") from exc
        return value


class StepSample(BaseModel):
    day: date
    steps: int = Field(ge=0, le=250_000)
    source: Literal["ios_pedometer", "android_foreground"]


class DayResponse(BaseModel):
    day: date
    steps: int
    goal: int
    goal_reached: bool
    source: str


class PeriodResponse(BaseModel):
    total_steps: int
    days_recorded: int
    days_goal_reached: int


class ActivityResponse(StepSettings):
    today: date
    current_streak: int
    longest_streak: int
    week: PeriodResponse
    month: PeriodResponse
    history: list[DayResponse]


def current_day(user: User) -> date:
    return datetime.now(timezone.utc).astimezone(ZoneInfo(user.activity_time_zone)).date()


def compute_streaks(reached_days: list[date], today: date) -> tuple[int, int]:
    if not reached_days:
        return 0, 0
    longest = run = 1
    previous = reached_days[0]
    for day in reached_days[1:]:
        run = run + 1 if (day - previous).days == 1 else 1
        longest = max(longest, run)
        previous = day
    current = run if (today - previous).days in (0, 1) else 0
    return current, longest


def summarize(rows: list[DayResponse], start: date) -> PeriodResponse:
    period = [row for row in rows if row.day >= start]
    return PeriodResponse(
        total_steps=sum(row.steps for row in period),
        days_recorded=len(period),
        days_goal_reached=sum(row.goal_reached for row in period),
    )


@router.get("", response_model=ActivityResponse)
def activity(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    today = current_day(user)
    days = db.scalars(select(ActivityDay).where(
        ActivityDay.user_id == user.id,
        ActivityDay.day >= today - timedelta(days=29),
        ActivityDay.day <= today,
    ).order_by(ActivityDay.day)).all()
    history = [
        DayResponse(day=row.day, steps=row.steps, goal=row.goal, goal_reached=row.steps >= row.goal, source=row.source)
        for row in days
    ]
    reached = db.scalars(select(ActivityDay.day).where(
        ActivityDay.user_id == user.id,
        ActivityDay.day <= today,
        ActivityDay.steps >= ActivityDay.goal,
    ).order_by(ActivityDay.day)).all()
    current, longest = compute_streaks(list(reached), today)
    return ActivityResponse(
        today=today, daily_goal=user.daily_step_goal, time_zone=user.activity_time_zone,
        current_streak=current, longest_streak=longest, history=history,
        week=summarize(history, today - timedelta(days=6)),
        month=summarize(history, today - timedelta(days=29)),
    )


@router.put("/settings", response_model=StepSettings)
def update_settings(
    data: StepSettings, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    locked = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    locked.daily_step_goal = data.daily_goal
    locked.activity_time_zone = data.time_zone
    row = db.get(ActivityDay, (user.id, current_day(locked)))
    if row is not None:
        row.goal = data.daily_goal
    db.commit()
    return data


@router.put("/steps", response_model=DayResponse)
def record_steps(data: StepSample, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    locked = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    if data.day != current_day(locked):
        raise HTTPException(409, "Дата должна совпадать с текущим днём часового пояса аккаунта")
    statement = insert(ActivityDay).values(
        user_id=user.id, day=data.day, goal=locked.daily_step_goal, steps=data.steps, source=data.source,
    )
    row = db.execute(statement.on_conflict_do_update(
        index_elements=[ActivityDay.user_id, ActivityDay.day],
        set_={
            "steps": func.greatest(ActivityDay.steps, statement.excluded.steps),
            "source": case((statement.excluded.steps > ActivityDay.steps, statement.excluded.source), else_=ActivityDay.source),
        },
    ).returning(ActivityDay.day, ActivityDay.steps, ActivityDay.goal, ActivityDay.source)).one()
    if row.steps >= row.goal:
        add_notification(
            db, user.id, "activity", "Дневная цель по шагам выполнена.",
            event_key=f"activity:{user.id}:{row.day}",
        )
    db.commit()
    return DayResponse(day=row.day, steps=row.steps, goal=row.goal, goal_reached=row.steps >= row.goal, source=row.source)
