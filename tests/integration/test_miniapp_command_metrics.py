"""Check rolling command counts using temporary tables in the local application DB."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from goaletto.config import Settings
from goaletto.infrastructure.miniapp_command_metrics import (
    miniapp_command_family,
    miniapp_navigation_family,
)
from goaletto.miniapp.navigation import record_navigation

pytestmark = pytest.mark.integration


async def test_counts_receipts_by_window_and_separates_live_command_types() -> None:
    settings = Settings()
    url = make_url(settings.database_url.get_secret_value())
    assert settings.environment == "development" and url.database == "goaletto"
    assert url.host in {"127.0.0.1", "localhost"}
    engine = create_async_engine(url, hide_parameters=True)
    at = datetime(2026, 11, 30, 12, tzinfo=UTC)
    manager = uuid4()
    try:
        async with AsyncSession(engine) as session, session.begin() as transaction:
            await session.execute(
                text(
                    """CREATE TEMP TABLE miniapp_command_receipts
                    (operation_id uuid PRIMARY KEY, manager_id uuid, kind text,
                     accepted_at timestamptz) ON COMMIT DROP"""
                )
            )
            await session.execute(
                text(
                    """CREATE TEMP TABLE accepted_commands
                    (operation_key text UNIQUE, manager_id uuid, kind text, source text)
                    ON COMMIT DROP"""
                )
            )
            for kind, age, match in (
                ("lineup.save", 1, None),
                ("lineup.save", 24, None),
                ("lineup.save", 25, None),
                ("lineup.save", -1, None),
                ("training.select", 10 * 24, None),
                ("training.select", 31 * 24, None),
                ("match.command", 1, ("substitution", "miniapp")),
                ("match.command", 1, ("tactics", "miniapp")),
                ("match.command", 1, ("mentality", "telegram")),
                ("unexpected-user-value", 1, None),
            ):
                operation = uuid4()
                await session.execute(
                    text("INSERT INTO miniapp_command_receipts VALUES (:op,:manager,:kind,:at)"),
                    {
                        "op": operation,
                        "manager": manager,
                        "kind": kind,
                        "at": at - timedelta(hours=age),
                    },
                )
                if match is not None:
                    await session.execute(
                        text("INSERT INTO accepted_commands VALUES (:key,:manager,:kind,:source)"),
                        {
                            "key": f"live:v1:{operation}",
                            "manager": manager,
                            "kind": match[0],
                            "source": match[1],
                        },
                    )
            metric = await miniapp_command_family(session, at)
            counts = {(s.labels["window"], s.labels["kind"]): s.value for s in metric.samples}
            assert counts["1d", "lineup.save"] == 2 and counts["7d", "lineup.save"] == 3
            assert counts["1d", "match.substitution"] == counts["1d", "match.tactics"] == 1
            assert counts["1d", "match.mentality"] == 0
            assert counts["1d", "match.command"] == counts["1d", "other"] == 1
            assert counts["30d", "training.select"] == 1 and counts["7d", "training.select"] == 0
            assert all(kind != "unexpected-user-value" for _, kind in counts)
            await session.execute(
                text(
                    """CREATE TEMP TABLE miniapp_navigation_receipts
                    (operation_id uuid PRIMARY KEY, screen text, accepted_at timestamptz)
                    ON COMMIT DROP"""
                )
            )

            @asynccontextmanager
            async def navigation_transaction():
                yield session

            db = SimpleNamespace(transaction=navigation_transaction)
            click = uuid4()
            await record_navigation(db, 321, click, "squad", at)
            await record_navigation(db, 321, click, "squad", at)
            await record_navigation(db, 321, uuid4(), "calendar", at - timedelta(days=2))
            clicked = await miniapp_navigation_family(session, at)
            screens = {(s.labels["window"], s.labels["screen"]): s.value for s in clicked.samples}
            assert screens["1d", "squad"] == 1
            assert screens["1d", "calendar"] == 0 and screens["7d", "calendar"] == 1
            await transaction.rollback()
    finally:
        await engine.dispose()
