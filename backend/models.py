from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Index,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from backend.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(
        String(254),
        unique=True,
        index=True,
    )
    password_hash: Mapped[str | None] = mapped_column(String(255))
    token_version: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
    )
    daily_step_goal: Mapped[int] = mapped_column(Integer, default=10_000, server_default="10000")
    activity_time_zone: Mapped[str] = mapped_column(String(100), default="UTC", server_default="UTC")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )


class LoginIdentity(Base):
    __tablename__ = "login_identities"
    __table_args__ = (UniqueConstraint("user_id", "provider", name="uq_login_identity_user_provider"),)

    provider: Mapped[str] = mapped_column(String(20), primary_key=True)
    subject: Mapped[str] = mapped_column(String(255), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))


class LoginChallenge(Base):
    __tablename__ = "login_challenges"

    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class PendingRegistration(Base):
    __tablename__ = "pending_registrations"

    email: Mapped[str] = mapped_column(String(254), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(255))
    code_hash: Mapped[str] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class ActivityDay(Base):
    __tablename__ = "activity_days"
    __table_args__ = (
        CheckConstraint("steps >= 0", name="ck_activity_nonnegative_steps"),
        CheckConstraint("goal BETWEEN 1 AND 100000", name="ck_activity_goal_range"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    steps: Mapped[int] = mapped_column(Integer)
    goal: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(25))


class AssistantChat(Base):
    __tablename__ = "assistant_chats"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(100))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class AssistantMessage(Base):
    __tablename__ = "assistant_messages"
    __table_args__ = (CheckConstraint("role IN ('user', 'assistant')", name="ck_assistant_role"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(Text)
    chat_id: Mapped[int | None] = mapped_column(ForeignKey("assistant_chats.id", ondelete="CASCADE"), index=True)


class PlannerEntry(Base):
    __tablename__ = "planner_entries"
    __table_args__ = (Index("ix_planner_entries_owner_day", "user_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    kind: Mapped[str] = mapped_column(String(12))
    data: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(default=1)


class HabitMark(Base):
    __tablename__ = "planner_habit_marks"

    habit_id: Mapped[int] = mapped_column(ForeignKey("planner_entries.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)


class UserPreferences(Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    settings: Mapped[dict] = mapped_column(JSON)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    token: Mapped[str] = mapped_column(String(200), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class Bracelet(Base):
    __tablename__ = "bracelets"

    detached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"),
        index=True,
    )
    serial_number: Mapped[str] = mapped_column(
        String(100),
        unique=True,
    )
    name: Mapped[str] = mapped_column(String(100))
    device_key_hash: Mapped[str] = mapped_column(String(255))
    device_public_key: Mapped[str | None] = mapped_column(Text)
    last_seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=None,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )


class DeviceEvent(Base):
    __tablename__ = "device_events"

    bracelet_id: Mapped[int] = mapped_column(ForeignKey("bracelets.id", ondelete="CASCADE"), primary_key=True)
    event_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    kind: Mapped[str] = mapped_column(String(12))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"
    __table_args__ = (UniqueConstraint("user_id", "email", name="uq_emergency_contact_email"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254))


class EmergencyDelivery(Base):
    __tablename__ = "emergency_deliveries"
    __table_args__ = (
        ForeignKeyConstraint(
            ["bracelet_id", "event_id"], ["device_events.bracelet_id", "device_events.event_id"], ondelete="CASCADE",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bracelet_id: Mapped[int] = mapped_column(Integer)
    event_id: Mapped[str] = mapped_column(String(32))
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("emergency_contacts.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(24), default="queued", index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Measurement(Base):
    __tablename__ = "measurements"
    __table_args__ = (
        CheckConstraint(
            "heart_rate > 0",
            name="ck_measurements_heart_rate",
        ),
        CheckConstraint(
            "spo2 BETWEEN 0 AND 100",
            name="ck_measurements_spo2",
        ),
        CheckConstraint(
            "battery_level BETWEEN 0 AND 100",
            name="ck_measurements_battery",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    bracelet_id: Mapped[int] = mapped_column(
        ForeignKey("bracelets.id"),
        index=True,
    )
    heart_rate: Mapped[int | None] = mapped_column(Integer)
    spo2: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(20), default="device_api", server_default="device_api")
    battery_level: Mapped[int | None] = mapped_column(Integer)
    measured_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        index=True,
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (
        CheckConstraint(
            "latitude BETWEEN -90 AND 90",
            name="ck_locations_latitude",
        ),
        CheckConstraint(
            "longitude BETWEEN -180 AND 180",
            name="ck_locations_longitude",
        ),
        CheckConstraint(
            "accuracy_m >= 0",
            name="ck_locations_accuracy",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    bracelet_id: Mapped[int] = mapped_column(
        ForeignKey("bracelets.id"),
        index=True,
    )
    source: Mapped[str] = mapped_column(
        String(20),
        default="phone",
        server_default="phone",
    )
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        index=True,
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )


class AlertRule(Base):
    __tablename__ = "alert_rules"
    __table_args__ = (
        CheckConstraint(
            "metric IN ('heart_rate', 'spo2', 'battery_level')",
            name="ck_alert_rules_metric",
        ),
        CheckConstraint(
            "min_value IS NOT NULL OR max_value IS NOT NULL",
            name="ck_alert_rules_has_boundary",
        ),
        CheckConstraint(
            "min_value <= max_value",
            name="ck_alert_rules_boundary_order",
        ),
        CheckConstraint(
            "cooldown_seconds >= 0",
            name="ck_alert_rules_cooldown",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    bracelet_id: Mapped[int] = mapped_column(
        ForeignKey("bracelets.id"),
        index=True,
    )
    metric: Mapped[str] = mapped_column(String(30))
    min_value: Mapped[float | None] = mapped_column(Float)
    max_value: Mapped[float | None] = mapped_column(Float)
    enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )
    cooldown_seconds: Mapped[int] = mapped_column(
        Integer,
        default=300,
    )
    last_triggered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=None,
    )


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"),
        index=True,
    )
    bracelet_id: Mapped[int | None] = mapped_column(
        ForeignKey("bracelets.id"),
        index=True,
    )
    measurement_id: Mapped[int | None] = mapped_column(
        ForeignKey("measurements.id"),
    )
    alert_rule_id: Mapped[int | None] = mapped_column(
        ForeignKey("alert_rules.id", ondelete="SET NULL"),
    )
    message: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(30), default="general", server_default="general")
    event_key: Mapped[str | None] = mapped_column(String(120), unique=True)
    push_status: Mapped[str] = mapped_column(String(24), default="idle", server_default="idle", index=True)
    push_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_read: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )


class Geofence(Base):
    __tablename__ = "geofences"

    __table_args__ = (
        CheckConstraint(
            "center_latitude BETWEEN -90 AND 90",
            name="ck_geofences_latitude",
        ),
        CheckConstraint(
            "center_longitude BETWEEN -180 AND 180",
            name="ck_geofences_longitude",
        ),
        CheckConstraint(
            "radius_m > 0",
            name="ck_geofences_radius",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )
    bracelet_id: Mapped[int | None] = mapped_column(
        ForeignKey("bracelets.id"),
        unique=True,
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tracking_key: Mapped[str | None] = mapped_column(String(48))
    stable_region: Mapped[str | None] = mapped_column(String(8))
    candidate_region: Mapped[str | None] = mapped_column(String(8))
    candidate_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    name: Mapped[str] = mapped_column(String(100))
    center_latitude: Mapped[float] = mapped_column(Float)
    center_longitude: Mapped[float] = mapped_column(Float)
    radius_m: Mapped[float] = mapped_column(Float)
    enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )
    outside_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
    )
    is_outside: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="false",
    )
    last_evaluated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
    )

class GeofenceMonitor(Base):
    __tablename__ = "geofence_monitors"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    tracker_id: Mapped[str] = mapped_column(String(36))
    source: Mapped[str] = mapped_column(String(8))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class GeofenceEvent(Base):
    __tablename__ = "geofence_events"
    __table_args__ = (Index("ix_geofence_events_owner_id", "user_id", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    zone_id: Mapped[int] = mapped_column(ForeignKey("geofences.id"))
    zone_name: Mapped[str] = mapped_column(String(100))
    transition: Mapped[str] = mapped_column(String(8))
    source: Mapped[str] = mapped_column(String(8))
    distance_m: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
    )

    code_hash: Mapped[str] = mapped_column(String(255))

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
    )

    attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    used: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )
class RateLimit(Base):
    __tablename__ = "rate_limits"

    key: Mapped[str] = mapped_column(
        String(255),
        primary_key=True,
    )

    request_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
    )

    window_started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        index=True,
    )
