"""Persist Mini App command outcomes atomically with their game effects."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0067_miniapp_command_receipts"
down_revision = "0066_existing_bot_kickoff"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "accepted_commands",
        sa.Column("source", sa.String(16), nullable=False, server_default="telegram"),
    )
    op.alter_column("accepted_commands", "telegram_update_id", nullable=True)
    op.create_check_constraint(
        "ck_command_source",
        "accepted_commands",
        "(source = 'telegram' AND telegram_update_id IS NOT NULL) OR "
        "(source = 'miniapp' AND telegram_update_id IS NULL)",
    )
    op.create_table(
        "miniapp_command_receipts",
        sa.Column("operation_id", sa.Uuid(), primary_key=True),
        sa.Column("manager_id", sa.Uuid(), sa.ForeignKey("managers.id"), nullable=False),
        sa.Column("ownership_id", sa.Uuid(), sa.ForeignKey("ownership_periods.id"), nullable=True),
        sa.Column("kind", sa.String(48), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("result", postgresql.JSONB(), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM miniapp_command_receipts)
               OR EXISTS (SELECT 1 FROM accepted_commands WHERE source = 'miniapp') THEN
                RAISE EXCEPTION 'Cannot drop saved Mini App command receipts';
            END IF;
        END $$;
    """)
    op.drop_table("miniapp_command_receipts")
    op.drop_constraint("ck_command_source", "accepted_commands", type_="check")
    op.alter_column("accepted_commands", "telegram_update_id", nullable=False)
    op.drop_column("accepted_commands", "source")
