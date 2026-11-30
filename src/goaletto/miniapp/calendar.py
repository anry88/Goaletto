"""Owned club calendar using the same plans and results as the Telegram bot."""

from datetime import UTC, datetime

from sqlalchemy import or_, select

from goaletto.application.schedule import ScheduleEntry, describe_matches, load_schedule
from goaletto.domain.kickoff import local_datetime
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import Fixture, FixturePlan, OwnershipPeriod
from goaletto.miniapp.auth import read_actor


def match_event(entry: ScheduleEntry, zone: str) -> dict[str, object]:
    return {
        "id": str(entry.id),
        "competition": entry.competition,
        "home": entry.home,
        "away": entry.away,
        "day": entry.day.isoformat(),
        "own": entry.own,
        "can_open": entry.can_open,
        "conditional": entry.conditional,
        "venue": entry.venue,
        "round": entry.round_number,
        "stage": entry.stage,
        "leg": entry.leg,
        "kickoff": local_datetime(entry.kickoff, zone) if entry.kickoff is not None else None,
        "status": entry.status,
        "focus": entry.focus,
        "intensity": entry.intensity,
        "score": entry.result.score if entry.result else entry.live_score,
        "winner": entry.result.winner if entry.result else None,
        "aggregate": entry.result.aggregate if entry.result else None,
        "penalties": entry.result.penalties if entry.result else None,
    }


async def load_calendar(
    database: Database, telegram_id: int, now: datetime, page: int
) -> dict[str, object]:
    async with database.transaction() as session:
        actor = await read_actor(session, telegram_id, now)
        screen = await load_schedule(
            session, actor, page, record=False, include_cancelled_training=True
        )
    return {
        "zone": screen.zone,
        "page": screen.page,
        "pages": screen.pages,
        "days": [
            {
                "day": day.day.isoformat(),
                "events": [match_event(entry, screen.zone) for entry in day.entries],
            }
            for day in screen.days
        ],
    }


async def load_next_match(database: Database, telegram_id: int, now: datetime) -> dict[str, object]:
    async with database.transaction() as session:
        actor = await read_actor(session, telegram_id, now)
        screen = await load_schedule(session, actor, record=False, days_per_page=11)
        active_plan = await session.scalar(
            select(FixturePlan)
            .join(Fixture, Fixture.id == FixturePlan.id)
            .join(
                OwnershipPeriod,
                or_(
                    Fixture.home_club_id == OwnershipPeriod.club_id,
                    Fixture.away_club_id == OwnershipPeriod.club_id,
                ),
            )
            .where(
                OwnershipPeriod.id == screen.ownership_id, Fixture.status.in_(("live", "paused"))
            )
            .order_by(Fixture.scheduled_start_at, Fixture.id)
            .limit(1)
        )
        entry: ScheduleEntry | None
        if active_plan:
            owner = await session.get(OwnershipPeriod, screen.ownership_id)
            assert owner is not None
            (current,) = await describe_matches(session, owner.club_id, [active_plan])
            entry = current
        else:
            candidates = (
                entry
                for day in screen.days
                for entry in day.entries
                if entry.competition != "training"
                and entry.status in {"scheduled", "unannounced"}
                and (entry.kickoff is None or entry.kickoff >= now)
            )
            entry = min(
                candidates,
                key=lambda entry: (
                    entry.day,
                    entry.kickoff is None,
                    entry.kickoff or datetime.max.replace(tzinfo=UTC),
                    entry.id,
                ),
                default=None,
            )
    if entry is None:
        return {"match": None}
    return {
        "match": {
            **match_event(entry, screen.zone),
            "lineup_lock": (
                local_datetime(entry.lineup_lock_at, screen.zone)
                if entry.lineup_lock_at is not None
                else None
            ),
            "locked": entry.lineup_lock_at is not None and entry.lineup_lock_at <= now,
        }
    }
