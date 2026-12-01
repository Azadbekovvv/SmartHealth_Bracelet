"""Persist daily step goals and activity."""

from alembic import op
import sqlalchemy as sa


revision = "13e5d836b210"
down_revision = "a01369d2c412"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("daily_step_goal", sa.Integer(), server_default="10000", nullable=False))
    op.add_column("users", sa.Column("activity_time_zone", sa.String(100), server_default="UTC", nullable=False))
    op.create_table(
        "activity_days",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("steps", sa.Integer(), nullable=False),
        sa.Column("goal", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(25), nullable=False),
        sa.CheckConstraint("steps >= 0", name="ck_activity_nonnegative_steps"),
        sa.CheckConstraint("goal BETWEEN 1 AND 100000", name="ck_activity_goal_range"),
    )


def downgrade():
    raise RuntimeError("Downgrade requires exporting activity history")
