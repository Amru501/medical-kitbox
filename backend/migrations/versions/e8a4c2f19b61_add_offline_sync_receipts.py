"""add offline sync receipts and conflict queue

Revision ID: e8a4c2f19b61
Revises: c6df1cd8580c
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "e8a4c2f19b61"
down_revision: Union[str, None] = "c6df1cd8580c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sync_receipts",
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=False),
        sa.Column("item_type", sa.String(length=32), nullable=False),
        sa.Column("server_id", sa.Uuid(), nullable=False),
        sa.Column("client_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("server_received_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name=op.f("fk_sync_receipts_actor_id_users"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("client_id", name=op.f("pk_sync_receipts")),
    )
    op.create_index(op.f("ix_sync_receipts_actor_id"), "sync_receipts", ["actor_id"], unique=False)
    op.create_table(
        "sync_conflicts",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=False),
        sa.Column("item_type", sa.String(length=32), nullable=False),
        sa.Column("server_id", sa.Uuid(), nullable=False),
        sa.Column("submitted_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("client_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("server_received_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("review_status", sa.String(length=16), server_default="pending", nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name=op.f("fk_sync_conflicts_actor_id_users"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sync_conflicts")),
        sa.UniqueConstraint("client_id", name=op.f("uq_sync_conflicts_client_id")),
    )
    op.create_index(op.f("ix_sync_conflicts_actor_id"), "sync_conflicts", ["actor_id"], unique=False)
    op.create_index(op.f("ix_sync_conflicts_review_status"), "sync_conflicts", ["review_status"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_sync_conflicts_review_status"), table_name="sync_conflicts")
    op.drop_index(op.f("ix_sync_conflicts_actor_id"), table_name="sync_conflicts")
    op.drop_table("sync_conflicts")
    op.drop_index(op.f("ix_sync_receipts_actor_id"), table_name="sync_receipts")
    op.drop_table("sync_receipts")
