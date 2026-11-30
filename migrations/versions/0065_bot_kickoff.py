"""Store the assigned kickoff preference of newly generated bot clubs."""

import sqlalchemy as sa
from alembic import op

revision = "0065_bot_kickoff"
down_revision = "0064_claim_starter_assets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("clubs", sa.Column("bot_kickoff_minute", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        "ck_club_bot_kickoff",
        "clubs",
        "bot_kickoff_minute BETWEEN 720 AND 1320 AND mod(bot_kickoff_minute, 30) = 0",
    )


def downgrade() -> None:
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM clubs WHERE bot_kickoff_minute IS NOT NULL) THEN
                RAISE EXCEPTION 'Assigned bot kickoff times require an additive migration';
            END IF;
        END $$
    """)
    op.drop_constraint("ck_club_bot_kickoff", "clubs", type_="check")
    op.drop_column("clubs", "bot_kickoff_minute")
