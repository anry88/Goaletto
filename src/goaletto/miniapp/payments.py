"""Issue Telegram invoice links for the shared durable Stars order."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from aiogram import Bot
from aiogram.types import LabeledPrice

from goaletto.application import stars
from goaletto.application.game_actions import PermissionDenied, owned_club
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import Manager, StarOrder
from goaletto.miniapp.auth import read_actor
from goaletto.presentation.i18n import using_locale
from goaletto.presentation.stars import invoice_copy


async def invoice_for_order(
    database: Database, bot: Bot, payer_id: int, key: UUID
) -> dict[str, Any]:
    at = datetime.now(UTC)
    async with database.transaction() as session:
        actor = await read_actor(session, payer_id, at)
        owner, club = await owned_club(session, actor)
        order = await session.get(StarOrder, key)
        if order is None or (order.payer_id, order.ownership_id, order.club_id) != (
            payer_id,
            owner.id,
            club.id,
        ):
            raise PermissionDenied("Stars order belongs to another owner")
        status = (
            "expired"
            if order.status in {"created", "approved"} and at >= order.expires_at
            else order.status
        )
        result = {
            "id": str(order.id),
            "status": status,
            "product": order.product,
            "amount": order.amount,
            "currency": order.currency,
            "expires_at": order.expires_at.isoformat(),
        }
        # An approved checkout may still deliver a receipt. Present its status on retry.
        if status != "created":
            return result
        if order.amount != stars.PRICES.get(order.product) or not await stars.eligible(
            session, order, at
        ):
            raise ValueError("Order terms changed")
        value, amount = stars.payload(order), order.amount
        manager = await session.get(Manager, actor.manager_id)
        with using_locale(manager.locale if manager else "ru"):
            title, description = invoice_copy(order.product)
    url = await bot.create_invoice_link(
        title=title,
        description=description,
        payload=value,
        provider_token="",
        currency="XTR",
        prices=[LabeledPrice(label=title, amount=amount)],
        request_timeout=8,
    )
    return {**result, "invoice_url": url}
