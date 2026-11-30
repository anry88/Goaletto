"""Claim/commit, fresh preflight/commit, bounded I/O, finish/commit."""

import asyncio
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application.outbox_delivery import (
    LeaseLost,
    Outcome,
    TelegramTransport,
    claim_outbox,
    deliver_claimed,
    finish_delivery,
    preflight_delivery,
    render_text,
)
from goaletto.infrastructure.models import Manager, OutboxDeliveryAttempt
from goaletto.presentation.i18n import using_locale


class TransactionSource(Protocol):
    def transaction(self) -> AbstractAsyncContextManager[AsyncSession]: ...


@dataclass(frozen=True)
class DeliveryStep:
    processed: bool
    retry_after: float | None = None
    outcome: str | None = None


def utc_now() -> datetime:
    return datetime.now(UTC)


MINIAPP_NOTICE_VIEWS = {
    "fixture_reminder": "match",
    "match_result": "history",
    "market_notice": "market",
    "scout_report": "scout",
    "staff_career": "staff",
    "friendly_invitation": "friendly",
    "training_cancelled": "training",
    "ownership_reminder": "home",
    "feedback_prompt": "feedback",
}


async def process_one_delivery(
    database: TransactionSource,
    transport: TelegramTransport,
    *,
    clock: Callable[[], datetime] = utc_now,
    miniapp_link_bot: str = "",
) -> DeliveryStep:
    token = str(uuid4())  # New token for every claim, including after restart.
    async with database.transaction() as session:
        claimed = await claim_outbox(session, clock(), lease_owner=token)
    if not claimed:
        return DeliveryStep(False)
    row = claimed[0]
    message_id, attempt = row.id, row.attempts
    try:
        async with database.transaction() as session:
            ready = await preflight_delivery(
                session,
                message_id,
                clock(),
                lease_owner=token,
                attempt=attempt,
                start_network=False,
            )
            manager = await session.scalar(
                select(Manager).where(Manager.telegram_id == row.chat_id)
            )
            chosen = manager.locale if manager is not None else "ru"
            timezone_name = (manager.timezone_name if manager is not None else None) or "UTC"
        if ready is None:
            return DeliveryStep(True)
        row, board_id = ready
        try:
            with using_locale(chosen if chosen in {"ru", "en"} else "ru"):
                render_started = clock()
                text = render_text(row.payload, timezone_name=timezone_name)
                view = MINIAPP_NOTICE_VIEWS.get(row.payload["kind"])
                if miniapp_link_bot and view:
                    label = "Open Goaletto" if chosen == "en" else "Открыть Goaletto"
                    url = f"https://t.me/{miniapp_link_bot}?start=app_{view}"
                    link = f'<a href="{url}">{label}</a>'
                    if len(text) + len(link) + 2 <= 3900:
                        text += "\n\n" + link
                rendered = clock()
                # A fresh guard after render; no transaction spans Telegram I/O.
                async with database.transaction() as session:
                    ready = await preflight_delivery(
                        session, message_id, clock(), lease_owner=token, attempt=attempt
                    )
                    if ready is None:
                        return DeliveryStep(True)
                    row, board_id = ready
                    observed = await session.get(OutboxDeliveryAttempt, (message_id, attempt))
                    assert observed is not None
                    observed.render_started_at, observed.rendered_at = render_started, rendered
                async with asyncio.timeout(30):
                    outcome, telegram_id, retry_after = await deliver_claimed(
                        row,
                        transport,
                        clock(),
                        existing_board_message_id=board_id,
                        timezone_name=timezone_name,
                        prepared_text=text,
                    )
        except LeaseLost:
            raise
        except ValueError:
            outcome, telegram_id, retry_after = Outcome.INVALID, None, None
        except TimeoutError:
            outcome, telegram_id, retry_after = Outcome.UNKNOWN, None, None
        async with database.transaction() as session:
            await finish_delivery(
                session,
                message_id,
                clock(),
                outcome,
                lease_owner=token,
                attempt=attempt,
                telegram_message_id=telegram_id,
                retry_after=retry_after,
            )
        # Pause this sender on Telegram 429; the game worker continues independently.
        return DeliveryStep(
            True, retry_after if outcome == Outcome.RATE_LIMITED else None, outcome.value
        )
    except LeaseLost:
        # Another claim now owns the receipt. Never overwrite its completion.
        return DeliveryStep(True)
