"""add prototype consent workflow and access grants

Revision ID: a91f57c0de42
Revises: f13ab902d4ce
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "a91f57c0de42"
down_revision: Union[str, None] = "f13ab902d4ce"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    consent_status = postgresql.ENUM(
        "requested", "approved", "rejected", "revoked", name="consent_status", create_type=False
    )
    consent_status.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "consents",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("source_facility_id", sa.Uuid(), nullable=False),
        sa.Column("recipient_facility_id", sa.Uuid(), nullable=False),
        sa.Column("requested_by_id", sa.Uuid(), nullable=False),
        sa.Column("decided_by_id", sa.Uuid(), nullable=True),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("data_scope", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column("consent_text_version", sa.String(length=80), nullable=False),
        sa.Column("method", sa.String(length=80), nullable=False),
        sa.Column("status", consent_status, nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["decided_by_id"], ["users.id"], name=op.f("fk_consents_decided_by_id_users"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], name=op.f("fk_consents_person_id_people"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["recipient_facility_id"], ["facilities.id"], name=op.f("fk_consents_recipient_facility_id_facilities"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["requested_by_id"], ["users.id"], name=op.f("fk_consents_requested_by_id_users"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["source_facility_id"], ["facilities.id"], name=op.f("fk_consents_source_facility_id_facilities"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_consents")),
    )
    op.create_index(op.f("ix_consents_person_id"), "consents", ["person_id"], unique=False)
    op.create_index(op.f("ix_consents_source_facility_id"), "consents", ["source_facility_id"], unique=False)
    op.create_index(op.f("ix_consents_recipient_facility_id"), "consents", ["recipient_facility_id"], unique=False)

    op.create_table(
        "access_grants",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("consent_id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("source_facility_id", sa.Uuid(), nullable=False),
        sa.Column("recipient_facility_id", sa.Uuid(), nullable=False),
        sa.Column("data_scope", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["consent_id"], ["consents.id"], name=op.f("fk_access_grants_consent_id_consents"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], name=op.f("fk_access_grants_person_id_people"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["recipient_facility_id"], ["facilities.id"], name=op.f("fk_access_grants_recipient_facility_id_facilities"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["source_facility_id"], ["facilities.id"], name=op.f("fk_access_grants_source_facility_id_facilities"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_access_grants")),
        sa.UniqueConstraint("consent_id", name=op.f("uq_access_grants_consent_id")),
    )
    op.create_index("ix_access_grants_person_recipient", "access_grants", ["person_id", "recipient_facility_id"], unique=False)
    op.create_index("ix_access_grants_expires_at", "access_grants", ["expires_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_access_grants_expires_at", table_name="access_grants")
    op.drop_index("ix_access_grants_person_recipient", table_name="access_grants")
    op.drop_table("access_grants")
    op.drop_index(op.f("ix_consents_recipient_facility_id"), table_name="consents")
    op.drop_index(op.f("ix_consents_source_facility_id"), table_name="consents")
    op.drop_index(op.f("ix_consents_person_id"), table_name="consents")
    op.drop_table("consents")
    sa.Enum(name="consent_status").drop(op.get_bind(), checkfirst=True)
