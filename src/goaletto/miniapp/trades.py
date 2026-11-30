"""Current transfer quotes, public offers and own-club transaction history."""

from typing import Any
from uuid import UUID

from sqlalchemy import case, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import candidates, market
from goaletto.application.game_actions import Actor, owned_club
from goaletto.domain.finances import MAX_MONEY
from goaletto.domain.market import BID_STEP, MIN_PRICE, minimum_bid
from goaletto.domain.match_types import POSITIONS
from goaletto.domain.world import SKILL_NAMES
from goaletto.infrastructure.models import (
    CandidateSigning,
    Manager,
    Person,
    PlayerRelease,
    TransferReceipt,
)
from goaletto.presentation.person_names import person_name

HISTORY_PAGE_SIZE = 10


def _context(screen: market.MarketScreen, zone: str) -> dict[str, Any]:
    return {
        "club_name": screen.club_name,
        "club_id": screen.club_id,
        "ownership_id": screen.ownership_id,
        "at": screen.at,
        "window": screen.window,
        "window_open": screen.window.contains(screen.at),
        "cash": screen.cash,
        "reserved": screen.reserved,
        "arrears": screen.arrears,
        "available": str(max(0, screen.cash - screen.reserved)),
        "reserved_amount": str(screen.reserved),
        "roster_size": screen.roster_size,
        "incoming": screen.incoming,
        "zone": zone,
        "positions": sorted(POSITIONS),
        "minimum_price": str(MIN_PRICE),
        "maximum_amount": str(MAX_MONEY),
    }


def _auction(screen: market.MarketScreen, item: market.MarketItem) -> dict[str, Any]:
    auction, bid, player = item.auction, item.highest, item.player
    own = auction.seller_club_id == screen.club_id
    hold = bid.amount if bid and bid.buyer_club_id == screen.club_id else 0
    available = max(0, screen.cash - screen.reserved) + hold
    minimum = (
        minimum_bid(auction.initial_price, bid.amount if bid else None)
        if bid is None or bid.amount <= MAX_MONEY - BID_STEP
        else None
    )
    active = auction.status == "open" and screen.at < auction.ends_at
    return {
        "auction": {
            "id": auction.id,
            "person_id": auction.person_id,
            "status": auction.status,
            "ends_at": auction.ends_at,
            "initial_price": auction.initial_price,
            "close_reason": auction.close_reason,
        },
        "player": {
            "id": item.person.id,
            "name": item.person.name,
            "display_name": person_name(item.person),
            "age": auction.player_age,
            "country_code": item.person.country_code,
            "position": player.position,
            "alternatives": player.alternative_positions,
            "skills": {key: getattr(player, key) for key in SKILL_NAMES[:8]},
            "injured_until": player.injured_until
            if player.injured_until is not None and player.injured_until > screen.at
            else None,
            "last_season": player.status == "last_season",
        },
        "seller": item.seller_name,
        "highest": {"amount": bid.amount} if bid else None,
        "own": own,
        "leading": hold > 0 and active,
        "price": str(bid.amount if bid else auction.initial_price),
        "initial_amount": str(auction.initial_price),
        "period_wage": str(auction.weekly_rate),
        "minimum_bid": str(minimum) if minimum is not None else None,
        "bid_budget": str(available),
        "waiting": auction.status == "open" and not active,
        "can_withdraw": (
            own and active and bid is None and auction.seller_ownership_id == screen.ownership_id
        ),
        "can_bid": (
            active
            and not own
            and screen.window.contains(screen.at)
            and not screen.arrears
            and player.status == "active"
            and minimum is not None
            and minimum <= available
            and screen.roster_size + screen.incoming - int(hold > 0) < 25
        ),
    }


async def _trade_history(
    session: AsyncSession,
    actor: Actor,
    page: int,
    zone: str,
) -> dict[str, Any]:
    _, club = await owned_club(session, actor)
    transfers = select(
        TransferReceipt.id.label("id"),
        case((TransferReceipt.seller_club_id == club.id, "sold"), else_="bought").label("kind"),
        TransferReceipt.snapshot["person_name"].astext.label("name"),
        TransferReceipt.price.label("amount"),
        TransferReceipt.transferred_at.label("at"),
    ).where(
        (TransferReceipt.seller_club_id == club.id) | (TransferReceipt.buyer_club_id == club.id)
    )
    signings = (
        select(
            CandidateSigning.operation_id,
            literal("signed"),
            Person.name,
            CandidateSigning.fee,
            CandidateSigning.signed_at,
        )
        .join(Person, Person.id == CandidateSigning.person_id)
        .where(CandidateSigning.club_id == club.id, CandidateSigning.kind == "player")
    )
    releases = select(
        PlayerRelease.id,
        literal("released"),
        PlayerRelease.name,
        PlayerRelease.compensation,
        PlayerRelease.confirmed_at,
    ).where(PlayerRelease.club_id == club.id, PlayerRelease.confirmed_at.is_not(None))
    statement = union_all(transfers, signings, releases).subquery()
    rows = (
        await session.execute(
            select(statement)
            .order_by(statement.c.at.desc(), statement.c.id)
            .offset(page * HISTORY_PAGE_SIZE)
            .limit(HISTORY_PAGE_SIZE + 1)
        )
    ).all()
    return {
        "entries": [
            {"kind": kind, "name": name, "amount": str(amount), "at": at}
            for _, kind, name, amount, at in rows[:HISTORY_PAGE_SIZE]
        ],
        "page": page,
        "has_next": len(rows) > HISTORY_PAGE_SIZE,
        "zone": zone,
    }


async def trade_read(
    session: AsyncSession,
    actor: Actor,
    resource: str,
    *,
    page: int,
    query: str,
    position: str | None,
    object_id: UUID | None,
) -> dict[str, Any]:
    if len(query) > 80 or position is not None and position not in POSITIONS:
        raise ValueError("Invalid market filters")
    manager = await session.get(Manager, actor.manager_id)
    zone = manager.timezone_name if manager is not None else "UTC"
    if resource == "market-history":
        return await _trade_history(session, actor, page, zone)
    if resource == "market-auction":
        if object_id is None:
            raise LookupError("Auction identity required")
        screen, item = await market.get_auction(
            session, actor, object_id, record=False, include_own_history=True
        )
        return {**_context(screen, zone), "item": _auction(screen, item)}
    screen = await market.load_market(
        session,
        actor,
        page if resource != "free-agents" else 0,
        record=False,
        query=query if resource != "free-agents" else "",
        position=position if resource != "free-agents" else None,
        own_only=resource == "market-own",
    )
    context = _context(screen, zone)
    if resource == "free-agents":
        pool = await candidates.load_candidates(session, actor, "player", record=False)
        items: list[dict[str, Any]] = []
        for candidate in pool.items:
            offer, person = candidate.offer, candidate.person
            if position is not None and position not in (offer.profile, *candidate.alternatives):
                continue
            if (
                query.casefold() not in person.name.casefold()
                and query.casefold() not in person_name(person).casefold()
            ):
                continue
            wage = candidate.wage or offer.weekly_rate
            items.append(
                {
                    "offer": {
                        "kind": offer.kind,
                        "profile": offer.profile,
                        "fee": offer.fee,
                        "weekly_rate": offer.weekly_rate,
                    },
                    "person": {
                        "id": person.id,
                        "name": person.name,
                        "display_name": person_name(person),
                        "age": person.age,
                        "country_code": person.country_code,
                    },
                    "position": offer.profile,
                    "alternatives": candidate.alternatives,
                    "skills": dict(zip(SKILL_NAMES[:8], candidate.skills, strict=True)),
                    "fee_amount": str(offer.fee),
                    "period_wage": str(wage),
                    "offered_at": offer.created_at,
                    "can_sign": (
                        screen.window.contains(screen.at)
                        and not screen.arrears
                        and screen.cash - screen.reserved >= offer.fee
                        and screen.roster_size + screen.incoming < 25
                    ),
                }
            )
        return {
            **context,
            "items": items,
            "page": 0,
            "pages": 1,
            "available_money": pool.available_money,
            "employed": pool.employed,
            "employee_ids": pool.employee_ids,
        }
    return {
        **context,
        "page": screen.page,
        "pages": screen.pages,
        "items": [_auction(screen, item) for item in screen.items],
        "sell_candidates": [
            {
                "id": person.id,
                "name": person_name(person),
                "age": person.age,
                "position": player.position,
            }
            for player, person in screen.sell_candidates
        ],
    }
