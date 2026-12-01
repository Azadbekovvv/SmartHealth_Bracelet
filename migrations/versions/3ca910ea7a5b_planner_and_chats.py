"""Add private planner entries, habit marks and chat threads."""

import sqlalchemy as sa
from alembic import op

revision = "3ca910ea7a5b"
down_revision = "e754298f41bb"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("bracelets", sa.Column("detached_at", sa.DateTime(timezone=True)))
    op.create_table(
        "assistant_chats",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(100), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_assistant_chats_user_id", "assistant_chats", ["user_id"])
    op.add_column("assistant_messages", sa.Column("chat_id", sa.Integer()))
    op.create_foreign_key(
        "fk_assistant_messages_chat_id", "assistant_messages", "assistant_chats",
        ["chat_id"], ["id"], ondelete="CASCADE",
    )
    op.create_index("ix_assistant_messages_chat_id", "assistant_messages", ["chat_id"])
    op.create_table(
        "planner_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
    )
    op.create_index("ix_planner_entries_owner_day", "planner_entries", ["user_id", "day"])
    op.create_table(
        "planner_habit_marks",
        sa.Column("habit_id", sa.Integer(), sa.ForeignKey("planner_entries.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
    )


def downgrade():
    raise RuntimeError("Downgrade requires a reviewed export of planner data and chat history")
