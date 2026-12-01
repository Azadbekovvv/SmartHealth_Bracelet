"""Preserve bracelet zones and add account zones and transition history."""

import sqlalchemy as sa
from alembic import op

revision = "79b21e6c5d09"
down_revision = "3ca910ea7a5b"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("geofences", sa.Column("user_id", sa.Integer()))
    op.execute("UPDATE geofences AS zone SET user_id = device.user_id FROM bracelets AS device WHERE zone.bracelet_id = device.id")
    op.alter_column("geofences", "user_id", existing_type=sa.Integer(), nullable=False)
    op.create_foreign_key("fk_geofences_user_id", "geofences", "users", ["user_id"], ["id"])
    op.create_index("ix_geofences_user_id", "geofences", ["user_id"])
    op.alter_column("geofences", "bracelet_id", existing_type=sa.Integer(), nullable=True)
    for name, field_type in (
        ("archived_at", sa.DateTime(timezone=True)), ("tracking_key", sa.String(48)),
        ("stable_region", sa.String(8)), ("candidate_region", sa.String(8)),
        ("candidate_since", sa.DateTime(timezone=True)),
    ):
        op.add_column("geofences", sa.Column(name, field_type))
    op.create_table(
        "geofence_monitors",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("tracker_id", sa.String(36), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "geofence_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("zone_id", sa.Integer(), sa.ForeignKey("geofences.id"), nullable=False),
        sa.Column("zone_name", sa.String(100), nullable=False),
        sa.Column("transition", sa.String(8), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("distance_m", sa.Float(), nullable=False),
        sa.Column("accuracy_m", sa.Float(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_geofence_events_owner_id", "geofence_events", ["user_id", "id"])


def downgrade():
    raise RuntimeError("Downgrade requires preserving account zones and event history")
