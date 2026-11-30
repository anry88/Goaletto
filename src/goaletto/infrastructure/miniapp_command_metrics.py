"""Count Mini App commands and navigation from their durable receipts."""

from collections import Counter
from datetime import datetime

from prometheus_client.core import GaugeMetricFamily, Metric
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.infrastructure.models import MINIAPP_SCREENS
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
"""
NAVIGATION_COUNTS = """
WITH observed AS (
    SELECT screen AS kind, accepted_at
    FROM miniapp_navigation_receipts
    WHERE accepted_at BETWEEN CAST(:at AS timestamptz) - INTERVAL '720 hours' AND :at
)
"""
WINDOW_COUNTS = """
SELECT kind,
    count(*) FILTER (WHERE accepted_at >= CAST(:at AS timestamptz) - INTERVAL '24 hours') AS "1d",
    count(*) FILTER (WHERE accepted_at >= CAST(:at AS timestamptz) - INTERVAL '168 hours') AS "7d",
    count(*) AS "30d"
FROM observed
GROUP BY kind
"""


async def miniapp_command_family(session: AsyncSession, at: datetime) -> Metric:
    return await _window_family(
        session,
        at,
        COUNTS,
        KINDS,
        "commands_accepted",
        "kind",
        "Accepted Mini App commands within each rolling window, counted once per receipt.",
    )


async def miniapp_navigation_family(session: AsyncSession, at: datetime) -> Metric:
    return await _window_family(
        session,
        at,
        NAVIGATION_COUNTS,
        frozenset(MINIAPP_SCREENS),
        "navigation_clicks",
        "screen",
        "Explicit Mini App section clicks within each rolling window, counted once per receipt.",
    )


async def _window_family(
    session: AsyncSession,
    at: datetime,
    query: str,
    kinds: frozenset[str],
    name: str,
    dimension: str,
    help_text: str,
) -> Metric:
    rows = (await session.execute(text(query + WINDOW_COUNTS), {"at": at})).mappings()
    counts: Counter[tuple[str, str]] = Counter()
    for row in rows:
        kind = row["kind"] if row["kind"] in kinds else "other"
        for window in WINDOWS:
            counts[window, kind] += int(row[window])
    family = GaugeMetricFamily(
        "goaletto_miniapp_" + name,
        help_text,
        labels=["window", dimension],
    )
    for window in WINDOWS:
        for kind in sorted((*kinds, "other")):
            family.add_metric([window, kind], counts[window, kind])
    return family
