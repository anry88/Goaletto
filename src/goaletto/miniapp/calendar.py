"""Owned club calendar using the same plans and results as the Telegram bot."""

from datetime import datetime

from goaletto.application.schedule import ScheduleEntry, load_schedule
from goaletto.domain.kickoff import local_datetime
from goaletto.infrastructure.database import Database
from goaletto.miniapp.auth import read_actor


def _event(entry: ScheduleEntry, zone: str) -> dict[str, object]:
    return {
        "competition": entry.competition,
        "home": entry.home,
        "away": entry.away,
        "kickoff": local_datetime(entry.kickoff, zone) if entry.kickoff is not None else None,
        "status": entry.status,
        "score": entry.result.score if entry.result else None,
        "aggregate": entry.result.aggregate if entry.result else None,
        "penalties": entry.result.penalties if entry.result else None,
    }


async def load_calendar(
    database: Database, telegram_id: int, now: datetime, page: int
) -> dict[str, object]:
    async with database.transaction() as session:
        actor = await read_actor(session, telegram_id, now)
        screen = await load_schedule(session, actor, page, record=False)
    return {
        "zone": screen.zone,
        "page": screen.page,
        "pages": screen.pages,
        "days": [
            {
                "day": day.day.isoformat(),
                "events": [_event(entry, screen.zone) for entry in day.entries],
            }
            for day in screen.days
        ],
    }
