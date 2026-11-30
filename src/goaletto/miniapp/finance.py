"""Finance documents for the current club, with exact money and saved invoices."""

from dataclasses import fields
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application.finances import FinanceScreen, load_finances
from goaletto.application.game_actions import Actor, PermissionDenied, owned_club
from goaletto.infrastructure.models import FinanceCycle, LedgerEntry, Manager

CYCLE_PAGE_SIZE = 10
MONEY_FIELDS = (
    "balance",
    "reserved",
    "arrears",
    "credit_limit",
    "weekly_player_wages",
    "weekly_staff_wages",
    "sponsor",
    "merchandise",
    "upkeep",
    "academy_upkeep",
)
MOVEMENT_FIELDS = (
    "cash_delta",
    "reserved_delta",
    "arrears_delta",
    "balance_after",
    "reserved_after",
    "arrears_after",
)
SPONSOR_FIELDS = ("basis", "tier", "place", "supporters", "starts_at", "ends_at", "review_at")
CYCLE_KINDS = (
    "sponsor",
    "merchandise",
    "player_salary",
    "staff_salary",
    "stadium_upkeep",
    "academy_upkeep",
)


def _movement(entry: LedgerEntry) -> dict[str, Any]:
    details = entry.request.get("details", {})
    visible = ("competition", "period_start", "period_end", "place", "days", "position")
    return {
        "kind": entry.kind,
        "cash_delta": entry.cash_delta,
        "balance_after": entry.balance_after,
        "occurred_at": entry.occurred_at,
        "sequence": entry.sequence,
        "money": {name: str(getattr(entry, name)) for name in MOVEMENT_FIELDS},
        "details": {name: details[name] for name in visible if name in details},
    }


def _cycle(cycle: FinanceCycle) -> dict[str, Any]:
    snapshot = cycle.snapshot
    amounts = snapshot.get("amounts", {})
    return {
        "id": cycle.id,
        "period_end": cycle.week_start,
        "applied_at": cycle.applied_at,
        "amounts": {kind: str(amounts[kind]) for kind in CYCLE_KINDS if kind in amounts},
    }


def finance_document(screen: FinanceScreen, zone: str) -> dict[str, Any]:
    data = {
        field.name: getattr(screen, field.name)
        for field in fields(screen)
        if field.name not in ("entries", "last_cycle", "sponsorship")
    }
    money = {name: str(getattr(screen, name)) for name in MONEY_FIELDS}
    money["available"] = str(max(0, screen.balance - screen.reserved))
    money["debt"] = str(max(0, -screen.balance))
    money["forecast"] = str(
        screen.sponsor
        + screen.merchandise
        - screen.weekly_player_wages
        - screen.weekly_staff_wages
        - screen.upkeep
        - screen.academy_upkeep
    )
    sponsor = screen.sponsorship
    data.update(
        money=money,
        assets={key: str(amount) for key, amount in (screen.valuation or {}).items()},
        entries=[_movement(entry) for entry in screen.entries],
        last_cycle=_cycle(screen.last_cycle) if screen.last_cycle else None,
        sponsorship=(
            {
                **{name: getattr(sponsor, name) for name in SPONSOR_FIELDS},
                "cycle_rate": str(sponsor.cycle_rate),
            }
            if sponsor
            else None
        ),
        zone=zone,
    )
    return data


async def finance_read(
    session: AsyncSession, actor: Actor, resource: str, *, page: int, object_id: UUID | None
) -> dict[str, Any]:
    manager = await session.get(Manager, actor.manager_id)
    zone = manager.timezone_name if manager else "UTC"
    if resource == "finances":
        return finance_document(await load_finances(session, actor, page, record=False), zone)
    _, club = await owned_club(session, actor)
    if resource == "finance-cycles":
        rows = (
            await session.scalars(
                select(FinanceCycle)
                .where(FinanceCycle.club_id == club.id)
                .order_by(FinanceCycle.week_start.desc(), FinanceCycle.id)
                .offset(page * CYCLE_PAGE_SIZE)
                .limit(CYCLE_PAGE_SIZE + 1)
            )
        ).all()
        return {
            "entries": [_cycle(row) for row in rows[:CYCLE_PAGE_SIZE]],
            "page": page,
            "has_next": len(rows) > CYCLE_PAGE_SIZE,
            "zone": zone,
        }
    cycle = await session.get(FinanceCycle, object_id) if object_id is not None else None
    if cycle is None or cycle.club_id != club.id:
        raise PermissionDenied("Finance period unavailable")
    entries = (
        await session.scalars(
            select(LedgerEntry)
            .where(
                LedgerEntry.club_id == club.id,
                LedgerEntry.operation_key.startswith(f"cycle:{cycle.week_start.isoformat()}:"),
            )
            .order_by(LedgerEntry.sequence)
        )
    ).all()
    return {
        **_cycle(cycle),
        "entries": [_movement(entry) for entry in entries],
        "zone": zone,
    }
