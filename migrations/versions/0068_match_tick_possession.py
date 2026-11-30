"""Publish existing possession calculation alongside newly committed match ticks."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0068_match_tick_possession"
down_revision = "0067_miniapp_command_receipts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "match_ticks", sa.Column("home_possession_bps", postgresql.ARRAY(sa.SmallInteger()))
    )
    op.create_check_constraint(
        "ck_tick_possession",
        "match_ticks",
        "home_possession_bps IS NULL OR ("
        "cardinality(home_possession_bps) = game_minute - (tick_number - 1) * 3 AND "
        "array_position(home_possession_bps, NULL) IS NULL AND "
        "0 <= ALL(home_possession_bps) AND 10000 >= ALL(home_possession_bps))",
    )


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM match_ticks WHERE home_possession_bps IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot remove recorded match possession';
            END IF;
        END $$;
    """)
    op.drop_constraint("ck_tick_possession", "match_ticks", type_="check")
    op.drop_column("match_ticks", "home_possession_bps")
