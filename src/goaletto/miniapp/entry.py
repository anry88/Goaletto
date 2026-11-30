"""Club entry through the shared Goaletto onboarding service."""

from datetime import datetime
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from goaletto.application.club_view import ClubCard, get_owned_club
from goaletto.application.game_actions import Actor, PermissionDenied, allocation_lock
from goaletto.application.onboarding import ClubOffer, claim_club, ensure_entry_capacity, offers
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import AnalyticsManager, Manager, OwnershipPeriod

CLAIM_NAMESPACE = UUID("e7510fcb-905e-4ea0-b7b4-8d97e492faa3")


async def list_offers(
    database: Database, telegram_id: int, page: int, now: datetime
) -> tuple[tuple[ClubOffer, ...], bool, datetime | None]:
    async with database.read_transaction() as session:
        blocked_until = await session.scalar(
            select(Manager.bankruptcy_until).where(Manager.telegram_id == telegram_id)
        )
        if blocked_until is not None and now < blocked_until:
            return (), False, blocked_until
        items = await offers(session, page)
        return (
            items,
            page < 10000 and len(items) == 5 and bool(await offers(session, page + 1)),
            None,
        )


async def select_club(
    database: Database,
    *,
    telegram_id: int,
    locale: str,
    club_id: UUID,
    operation: UUID,
    now: datetime,
) -> tuple[ClubCard, str]:
    async with database.transaction() as session:
        await allocation_lock(session)
        # A Mini App manager shares the same identity as the bot. Closed-test
        # registrations do not generate acquisition events or a Telegram Update.
        await session.execute(
            insert(Manager)
            .values(
                telegram_id=telegram_id,
                locale=locale,
                is_internal=True,
                first_game_start_at=now,
                bot_available=False,
            )
            .on_conflict_do_nothing(index_elements=[Manager.telegram_id])
        )
        manager = (
            await session.scalars(select(Manager).where(Manager.telegram_id == telegram_id))
        ).one()
        analytics_id = await session.scalar(
            select(AnalyticsManager.id).where(AnalyticsManager.manager_id == manager.id)
        )
        actor = Actor(
            manager.id,
            telegram_id,
            analytics_id,
            uuid5(CLAIM_NAMESPACE, f"{telegram_id}:{operation}"),
            now,
        )
        try:
            card = await get_owned_club(session, actor, record=False)
        except PermissionDenied:
            await claim_club(session, actor, club_id)
            card = await get_owned_club(session, actor, record=False)
        return card, manager.locale


async def prepare_entry(database: Database, telegram_id: int, now: datetime) -> str:
    """Queue the existing reserve job after an explicit entry request."""
    async with database.transaction() as session:
        await allocation_lock(session)
        manager = await session.scalar(select(Manager).where(Manager.telegram_id == telegram_id))
        if manager is not None:
            if manager.bankruptcy_until is not None and manager.bankruptcy_until > now:
                return "blocked"
            owner = await session.scalar(
                select(OwnershipPeriod.id).where(
                    OwnershipPeriod.manager_id == manager.id,
                    OwnershipPeriod.ended_at.is_(None),
                    OwnershipPeriod.expires_at > now,
                )
            )
            if owner is not None:
                return "owned"
        await ensure_entry_capacity(session, now)
        return "available" if await offers(session) else "preparing"
