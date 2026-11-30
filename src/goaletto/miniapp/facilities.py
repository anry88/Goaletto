"""Own-club infrastructure documents and saved academy cohorts."""

from dataclasses import fields
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import academy, stadium
from goaletto.application.game_actions import Actor, PermissionDenied, owned_club
from goaletto.domain.academy import MAX_LEVEL, academy_upkeep
from goaletto.domain.finances import (
    STADIUM_CAPACITIES,
    STADIUM_PRICES,
    stadium_upkeep,
    ticket_income,
)
from goaletto.domain.stadium import EXPANSION_DAYS, match_stage, stadium_level
from goaletto.infrastructure.models import AcademyCandidate, Manager, Season, StadiumExpansion
from goaletto.presentation.person_names import person_name

COHORT_PAGE_SIZE = 10


def _document(row: Any, *omitted: str) -> dict[str, Any]:
    return {f.name: getattr(row, f.name) for f in fields(row) if f.name not in omitted}


def _candidate(row: academy.CandidateView) -> dict[str, Any]:
    return {
        **_document(row, "caps"),
        "display_name": person_name(row),
        "high_potential": row.high_potential,
    }


def _cohort(season: Season) -> dict[str, Any]:
    return {"season_id": season.id, "number": season.number, "starts_at": season.starts_at}


async def load_facilities(
    session: AsyncSession,
    actor: Actor,
    resource: str,
    *,
    page: int,
    object_id: UUID | None,
) -> dict[str, Any]:
    manager = await session.get(Manager, actor.manager_id)
    zone = manager.timezone_name if manager is not None else "UTC"
    if resource == "academy":
        screen = await academy.load_academy(session, actor, record=False)
        return {
            **_document(screen, "candidates"),
            "candidates": [_candidate(row) for row in screen.candidates],
            "maximum_level": MAX_LEVEL,
            "roster_limit": academy.ROSTER_LIMIT,
            "next_upkeep": (
                academy_upkeep(screen.level + 1) if screen.next_upgrade_cost is not None else None
            ),
            "zone": zone,
        }
    if resource == "stadium":
        screen_stadium = await stadium.load_stadium(session, actor, record=False)
        level = stadium_level(screen_stadium.capacity)
        fans: int | None
        capacity: int | None
        if screen_stadium.locked:
            fans = screen_stadium.locked.home_fans
            capacity = screen_stadium.locked.stadium_capacity
        elif screen_stadium.projected:
            fans = screen_stadium.projected.fans
            capacity = screen_stadium.projected.capacity
        else:
            fans = capacity = None
        next_expansion = None
        if screen_stadium.expansion is None and level < len(STADIUM_CAPACITIES):
            target = STADIUM_CAPACITIES[level]
            next_expansion = {
                "capacity": target,
                "cost": str(STADIUM_PRICES[level]),
                "upkeep": stadium_upkeep(target),
                "days": EXPANSION_DAYS,
            }
        _, club = await owned_club(session, actor)
        expansions = await session.scalars(
            select(StadiumExpansion)
            .where(StadiumExpansion.club_id == club.id, StadiumExpansion.status == "finished")
            .order_by(StadiumExpansion.completed_at.desc(), StadiumExpansion.id)
            .limit(10)
        )
        expansion = screen_stadium.expansion
        return {
            **_document(screen_stadium, "expansion"),
            "level": level,
            "maximum_level": len(STADIUM_CAPACITIES),
            "upkeep": stadium_upkeep(screen_stadium.capacity),
            "zone": zone,
            "stage": match_stage(screen_stadium.next_competition, screen_stadium.next_stage),
            "crowd": (
                {
                    "fans": fans,
                    "capacity": capacity,
                    "tickets": ticket_income(fans, capacity),
                    "locked": screen_stadium.locked is not None,
                }
                if fans is not None and capacity is not None
                else None
            ),
            "next_expansion": next_expansion,
            "expansion": (
                {
                    "id": expansion.id,
                    "status": expansion.status,
                    "to_capacity": expansion.to_capacity,
                    "due_at": expansion.due_at,
                    "cost": expansion.cost,
                }
                if expansion
                else None
            ),
            "completed_expansions": [
                {
                    "from_capacity": row.from_capacity,
                    "to_capacity": row.to_capacity,
                    "cost": row.cost,
                    "completed_at": row.completed_at,
                }
                for row in expansions
            ],
        }
    _, club = await owned_club(session, actor)
    if resource == "academy-history":
        rows = (
            await session.execute(
                select(Season, func.count(AcademyCandidate.id))
                .join(AcademyCandidate, AcademyCandidate.season_id == Season.id)
                .where(AcademyCandidate.club_id == club.id)
                .group_by(Season.id)
                .order_by(Season.starts_at.desc(), Season.id)
                .offset(page * COHORT_PAGE_SIZE)
                .limit(COHORT_PAGE_SIZE + 1)
            )
        ).all()
        return {
            "entries": [
                {**_cohort(season), "count": count} for season, count in rows[:COHORT_PAGE_SIZE]
            ],
            "page": page,
            "has_next": len(rows) > COHORT_PAGE_SIZE,
            "zone": zone,
        }
    season = await session.get(Season, object_id) if object_id is not None else None
    candidates = (
        await session.scalars(
            select(AcademyCandidate)
            .where(AcademyCandidate.club_id == club.id, AcademyCandidate.season_id == object_id)
            .order_by(AcademyCandidate.generation.desc(), AcademyCandidate.slot)
        )
    ).all()
    if season is None or not candidates:
        raise PermissionDenied("Academy cohort unavailable")
    return {
        **_cohort(season),
        "candidates": [_candidate(academy.candidate_view(row)) for row in candidates],
        "zone": zone,
    }
