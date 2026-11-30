"""Count accepted Mini App operations from their durable receipts."""

from collections import Counter
from datetime import datetime

from prometheus_client.core import GaugeMetricFamily, Metric
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.miniapp.commands import COMMANDS

WINDOWS = ("1d", "7d", "30d")
MATCH_KINDS = ("match.mentality", "match.substitution", "match.tactics", "match.instruction")
KINDS = frozenset((*COMMANDS, *MATCH_KINDS))

COUNTS = """
WITH observed AS (
    SELECT
        CASE WHEN c.kind IN ('substitution','tactics','mentality','instruction')
             THEN 'match.' || c.kind ELSE r.kind END AS kind,
        r.accepted_at
    FROM miniapp_command_receipts r
    LEFT JOIN accepted_commands c
        ON r.kind = 'match.command'
        AND c.operation_key = 'live:v1:' || r.operation_id::text
        AND c.manager_id = r.manager_id
        AND c.source = 'miniapp'
    WHERE r.accepted_at BETWEEN CAST(:at AS timestamptz) - INTERVAL '720 hours' AND :at
)
SELECT kind,
    count(*) FILTER (WHERE accepted_at >= CAST(:at AS timestamptz) - INTERVAL '24 hours') AS "1d",
    count(*) FILTER (WHERE accepted_at >= CAST(:at AS timestamptz) - INTERVAL '168 hours') AS "7d",
    count(*) AS "30d"
FROM observed
GROUP BY kind
"""


async def miniapp_command_family(session: AsyncSession, at: datetime) -> Metric:
    rows = (await session.execute(text(COUNTS), {"at": at})).mappings()
    counts: Counter[tuple[str, str]] = Counter()
    for row in rows:
        kind = row["kind"] if row["kind"] in KINDS else "other"
        for window in WINDOWS:
            counts[window, kind] += int(row[window])
    family = GaugeMetricFamily(
        "goaletto_miniapp_commands_accepted",
        "Accepted Mini App commands within each rolling window, counted once per receipt.",
        labels=["window", "kind"],
    )
    for window in WINDOWS:
        for kind in sorted((*KINDS, "other")):
            family.add_metric([window, kind], counts[window, kind])
    return family
