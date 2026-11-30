"""Persist device event proofs, preferences and notification delivery state."""

from alembic import op
import sqlalchemy as sa


revision = "d31a0bf950e2"
down_revision = "b9c20ff17a5d"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "user_preferences",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("settings", sa.JSON(), nullable=False),
    )
    op.create_table(
        "push_subscriptions",
        sa.Column("token", sa.String(200), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])
    op.add_column("bracelets", sa.Column("device_public_key", sa.Text()))
    op.add_column("measurements", sa.Column("source", sa.String(20), server_default="device_api", nullable=False))
    op.create_table(
        "device_events",
        sa.Column("bracelet_id", sa.Integer(), sa.ForeignKey("bracelets.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("event_id", sa.String(32), primary_key=True),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("latitude", sa.Float()),
        sa.Column("longitude", sa.Float()),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "emergency_contacts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.UniqueConstraint("user_id", "email", name="uq_emergency_contact_email"),
    )
    op.create_table(
        "emergency_deliveries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("bracelet_id", sa.Integer(), nullable=False),
        sa.Column("event_id", sa.String(32), nullable=False),
        sa.Column("contact_id", sa.Integer(), sa.ForeignKey("emergency_contacts.id", ondelete="SET NULL")),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["bracelet_id", "event_id"], ["device_events.bracelet_id", "device_events.event_id"], ondelete="CASCADE",
        ),
    )
    op.create_index("ix_emergency_deliveries_status", "emergency_deliveries", ["status"])
    op.alter_column("notifications", "bracelet_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("notifications", sa.Column("category", sa.String(30), server_default="general", nullable=False))
    op.add_column("notifications", sa.Column("event_key", sa.String(120)))
    op.create_unique_constraint(None, "notifications", ["event_key"])
    op.add_column("notifications", sa.Column("push_status", sa.String(24), server_default="idle", nullable=False))
    op.add_column("notifications", sa.Column("push_started_at", sa.DateTime(timezone=True)))
    op.create_index("ix_notifications_push_status", "notifications", ["push_status"])


def downgrade():
    raise RuntimeError("Downgrade requires exporting device events and notification state")
