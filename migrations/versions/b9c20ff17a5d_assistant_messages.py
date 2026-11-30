"""Store private assistant chat history."""

from alembic import op
import sqlalchemy as sa


revision = "b9c20ff17a5d"
down_revision = "13e5d836b210"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assistant_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant')", name="ck_assistant_role"),
    )
    op.create_index("ix_assistant_messages_user_id", "assistant_messages", ["user_id"])


def downgrade():
    raise RuntimeError("Downgrade requires exporting assistant messages")
