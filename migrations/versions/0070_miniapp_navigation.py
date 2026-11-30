"""Store pseudonymous Mini App navigation receipts for operator metrics."""

import sqlalchemy as sa
from alembic import op

revision = "0070_miniapp_navigation"
down_revision = "0069_journey_interface"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "miniapp_navigation_receipts",
        sa.Column("operation_id", sa.Uuid(), primary_key=True),
        sa.Column("screen", sa.String(24), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "screen IN ('academy','calendar','champions','choose-club','country','cup',"
            "'feedback','finances','free-agents','friendly','help','history','lineup','live-match',"
            "'market','match','player','rename','scout','seasons','settings','squad','stadium',"
            "'staff','staff-market','standings','stars','training')",
            name="ck_miniapp_navigation_screen",
        ),
    )
    op.create_index("ix_miniapp_navigation_time", "miniapp_navigation_receipts", ["accepted_at"])


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM miniapp_navigation_receipts) THEN
                RAISE EXCEPTION 'Cannot discard recorded Mini App navigation';
            END IF;
        END $$;
    """)
    op.drop_table("miniapp_navigation_receipts")
