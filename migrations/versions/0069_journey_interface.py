"""Keep the activity interface alongside the immutable journey envelope."""

import sqlalchemy as sa
from alembic import op

revision = "0069_journey_interface"
down_revision = "0068_match_tick_possession"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("journey_events", sa.Column("interface", sa.String(16), nullable=True))
    op.create_check_constraint(
        "ck_journey_interface",
        "journey_events",
        "interface IS NULL OR (origin = 'user' AND interface IN ('telegram','miniapp'))",
    )


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM journey_events WHERE interface IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot discard recorded activity interfaces';
            END IF;
        END $$;
    """)
    op.drop_constraint("ck_journey_interface", "journey_events", type_="check")
    op.drop_column("journey_events", "interface")
