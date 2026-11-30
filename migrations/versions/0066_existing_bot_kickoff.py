"""Assign kickoff slots to existing clubs currently run by bots."""

from alembic import op

revision = "0066_existing_bot_kickoff"
down_revision = "0065_bot_kickoff"
branch_labels = None
depends_on = None

ASSIGN_SLOTS = """
WITH bots AS MATERIALIZED (
    SELECT club.id, club.bot_kickoff_minute
    FROM clubs AS club
    WHERE club.owner_telegram_id IS NULL
      AND NOT EXISTS (
          SELECT 1 FROM ownership_periods AS ownership
          WHERE ownership.club_id = club.id
            AND ownership.ended_at IS NULL
            AND ownership.expires_at > statement_timestamp()
      )
),
missing AS MATERIALIZED (
    SELECT id, row_number() OVER (ORDER BY id) AS assignment
    FROM bots
    WHERE bot_kickoff_minute IS NULL
),
slot_loads AS (
    SELECT slot.minute, count(bots.id) AS occupied
    FROM generate_series(720, 1320, 30) AS slot(minute)
    LEFT JOIN bots ON bots.bot_kickoff_minute = slot.minute
    GROUP BY slot.minute
),
available AS (
    SELECT minute, row_number() OVER (ORDER BY occupied + step.load_increment, minute) AS assignment
    FROM slot_loads
    CROSS JOIN generate_series(0, (SELECT count(*) FROM missing) - 1) AS step(load_increment)
)
UPDATE clubs AS club
SET bot_kickoff_minute = available.minute
FROM missing
JOIN available USING (assignment)
WHERE club.id = missing.id
  AND club.bot_kickoff_minute IS NULL;
"""


def upgrade() -> None:
    # Same transaction lock as world generation and ownership changes.
    op.execute("SELECT pg_advisory_xact_lock(710045001)")
    # Each slot offers a sequence of places at load+0, load+1, and so on.
    # Taking the smallest offers is equivalent to assigning one bot at a time.
    op.execute(ASSIGN_SLOTS)


def downgrade() -> None:
    raise RuntimeError("Saved bot kickoff preferences cannot be unassigned")
