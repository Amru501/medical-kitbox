"""add visit reports table

Revision ID: c2b4d6e8f0a1
Revises: a91f57c0de42
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c2b4d6e8f0a1"
down_revision: Union[str, None] = "a91f57c0de42"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "visit_reports",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("visit_id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("facility_id", sa.Uuid(), nullable=False),
        sa.Column("generated_by_id", sa.Uuid(), nullable=False),
        sa.Column("filename", sa.String(length=80), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("password_rotated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("emailed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("email_attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["facility_id"], ["facilities.id"], name=op.f("fk_visit_reports_facility_id_facilities"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["generated_by_id"], ["users.id"], name=op.f("fk_visit_reports_generated_by_id_users"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], name=op.f("fk_visit_reports_person_id_people"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["visit_id"], ["visits.id"], name=op.f("fk_visit_reports_visit_id_visits"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_visit_reports")),
        sa.UniqueConstraint("filename", name=op.f("uq_visit_reports_filename")),
        sa.UniqueConstraint("visit_id", "person_id", name="uq_visit_reports_visit_person"),
    )
    op.create_index("ix_visit_reports_facility_id", "visit_reports", ["facility_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_visit_reports_facility_id", table_name="visit_reports")
    op.drop_table("visit_reports")
