"""Settings options and payer-scoped Stars history."""

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import notification_preferences, stars
from goaletto.domain.nationalities import COUNTRIES, country_label
from goaletto.infrastructure.models import Manager, PaySupportRequest, StarOrder, StarPayment
from goaletto.miniapp.auth import read_actor

PAGE_SIZE = 10


def country_options(locale: str) -> list[dict[str, str]]:
    return [
        {"code": code, "label": country_label(code, locale)}
        for code in sorted(COUNTRIES, key=lambda code: country_label(code, locale)[3:].casefold())
    ]


async def stars_history(
    session: AsyncSession,
    payer: int,
    now: datetime,
    page: int,
) -> dict[str, Any]:
    orders = (
        await session.scalars(
            select(StarOrder)
            .where(StarOrder.payer_id == payer)
            .order_by(StarOrder.created_at.desc(), StarOrder.id)
            .offset(page * PAGE_SIZE)
            .limit(PAGE_SIZE + 1)
        )
    ).all()
    payments = (
        await session.scalars(
            select(StarPayment)
            .where(StarPayment.payer_id == payer)
            .order_by(StarPayment.received_at.desc(), StarPayment.id)
            .offset(page * PAGE_SIZE)
            .limit(PAGE_SIZE + 1)
        )
    ).all()
    support = (
        (
            await session.scalars(
                select(PaySupportRequest).where(
                    PaySupportRequest.payer_id == payer,
                    PaySupportRequest.payment_id.in_(
                        [payment.id for payment in payments[:PAGE_SIZE]]
                    ),
                )
            )
        ).all()
        if payments
        else ()
    )
    by_payment = {row.payment_id: row for row in support}
    manager = await session.scalar(select(Manager).where(Manager.telegram_id == payer))
    state = None
    if manager is not None:
        state = await notification_preferences.get_settings(
            session, await read_actor(session, payer, now)
        )
    return {
        "page": page,
        "has_next": len(orders) > PAGE_SIZE or len(payments) > PAGE_SIZE,
        "zone": manager.timezone_name if manager else "UTC",
        "ownership_id": state.ownership_id if state else None,
        "rename_available": state.rename_available if state else False,
        "vip_until": state.vip_until if state else None,
        "prices": stars.PRICES,
        "orders": [
            {
                "id": row.id,
                "product": row.product,
                "amount": row.amount,
                "created_at": row.created_at,
                "expires_at": row.expires_at,
                "status": "expired"
                if row.status in {"created", "approved"} and row.expires_at <= now
                else row.status,
            }
            for row in orders[:PAGE_SIZE]
        ],
        "payments": [
            {
                "id": row.id,
                "order_id": row.order_id,
                "product": row.product,
                "amount": row.amount,
                "received_at": row.received_at,
                "refunded_at": row.refunded_at,
                "vip_until": row.vip_until,
                "status": row.status,
                "support": _support_info(by_payment[row.id]) if row.id in by_payment else None,
            }
            for row in payments[:PAGE_SIZE]
        ],
    }


def _support_info(row: PaySupportRequest) -> dict[str, Any]:
    last = next((item for item in reversed(row.audit) if item["action"] in {"ask", "reject"}), {})
    return {
        "id": row.id,
        "status": row.status,
        "reason": row.reason,
        "question": last.get("text") if row.status in {"info", "rejected"} else None,
    }
