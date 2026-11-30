"""Mini App views over persisted tournament draws, ties and fixture receipts."""

from itertools import groupby
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application.champions import host_seasons_for
from goaletto.application.game_actions import Actor, PermissionDenied, owned_club
from goaletto.application.history import get_club_results, get_club_seasons_page, get_season_archive
from goaletto.application.schedule import describe_matches, fixture_club_names
from goaletto.domain.kickoff import local_datetime
from goaletto.infrastructure.models import (
    ChampionsTie,
    ChampionsTournament,
    CupTie,
    FixturePlan,
    Manager,
    NeutralFinalBooking,
)
from goaletto.miniapp.calendar import match_event

Tie = CupTie | ChampionsTie


def _stage(tie: Tie) -> str:
    return tie.round_key if isinstance(tie, CupTie) else tie.round_label


def _order(tie: Tie) -> tuple[int, int, UUID]:
    if isinstance(tie, CupTie):
        return tie.cup_days[0], 0, tie.id
    return tie.champions_cycles[0], tie.tie_index, tie.id


async def load_tournament(
    session: AsyncSession,
    actor: Actor,
    resource: str,
    page: int,
    selected: UUID | None,
) -> dict[str, Any]:
    _, club = await owned_club(session, actor)
    manager = await session.get(Manager, actor.manager_id)
    zone = manager.timezone_name if manager else "UTC"
    if resource == "friendly-history":
        history = await get_club_results(
            session,
            actor,
            max(1, page),
            competition="friendly",
            record=False,
            allow_unavailable_reports=True,
        )
        return {"history": history, "zone": zone}

    if resource == "match-detail":
        if selected is None:
            raise ValueError("Missing fixture ID")
        plan = await session.get(FixturePlan, selected)
        if plan is None or (
            club.id not in (plan.home_club_id, plan.away_club_id)
            and str(club.id) not in plan.possible_club_ids
        ):
            raise PermissionDenied("Fixture is unavailable")
        (entry,) = await describe_matches(session, club.id, [plan])
        venue = await session.get(NeutralFinalBooking, selected) if plan.neutral else None
        return {
            **match_event(entry, zone),
            "zone": zone,
            "venue_name": venue.venue_name if venue else None,
            "lineup_lock": local_datetime(entry.lineup_lock_at, zone)
            if entry.lineup_lock_at
            else None,
            "locked": entry.lineup_lock_at is not None and entry.lineup_lock_at <= actor.at,
        }

    seasons = await get_club_seasons_page(session, actor, 1, record=False)
    if not seasons.entries:
        return {"groups": [], "rounds": [], "ties": [], "participants": []}
    season_id = seasons.entries[0].season_id
    if resource == "standings":
        archive = await get_season_archive(session, actor, selected or season_id, record=False)
        return {
            "archive": archive,
            "table": [
                {
                    "name": row.name,
                    "played": row.played,
                    "won": row.won,
                    "drawn": row.drawn,
                    "lost": row.lost,
                    "goals_for": row.goals_for,
                    "goals_against": row.goals_against,
                    "goal_difference": row.goal_difference,
                    "points": row.points,
                    "own": row.club_id == club.id,
                    "vip": row.club_id in archive.vip_clubs,
                }
                for row in archive.table
            ],
        }
    if resource == "cup":
        ties: list[Tie] = list(
            (await session.scalars(select(CupTie).where(CupTie.season_id == season_id))).all()
        )
        groups: list[dict[str, Any]] = []
        active_id = None
        participants: list[str] = []
        host = season_id
    else:
        tournaments = (
            await session.scalars(
                select(ChampionsTournament)
                .where(ChampionsTournament.season_id.in_(host_seasons_for(season_id)))
                .order_by(ChampionsTournament.tier, ChampionsTournament.group_index)
            )
        ).all()
        if not tournaments:
            return {"groups": [], "rounds": [], "ties": [], "participants": []}
        own = await session.scalar(
            select(ChampionsTie.tournament_id)
            .where(
                ChampionsTie.tournament_id.in_([t.id for t in tournaments]),
                ((ChampionsTie.home_kind == "club") & (ChampionsTie.home_club_id == club.id))
                | ((ChampionsTie.away_kind == "club") & (ChampionsTie.away_club_id == club.id)),
            )
            .limit(1)
        )
        tournament = next((t for t in tournaments if t.id == (selected or own)), None)
        if tournament is None:
            if selected is not None:
                raise PermissionDenied("Champions group is unavailable")
            tournament = tournaments[0]
        active_id, host = tournament.id, tournament.season_id
        groups = [
            {
                "id": t.id,
                "tier": t.tier,
                "group": t.group_index + 1,
                "count": t.participant_count,
                "own": t.id == own,
            }
            for t in tournaments
        ]
        ties = list(
            (
                await session.scalars(
                    select(ChampionsTie).where(ChampionsTie.tournament_id == active_id)
                )
            ).all()
        )
        names = await fixture_club_names(
            session,
            {
                club_id
                for tie in ties
                for kind, club_id in (
                    (tie.home_kind, tie.home_club_id),
                    (tie.away_kind, tie.away_club_id),
                )
                if kind == "club" and club_id is not None
            },
        )
        participants = sorted(names.values(), key=str.casefold)

    rounds = {stage: list(rows) for stage, rows in groupby(sorted(ties, key=_order), key=_stage)}
    if not rounds:
        return {"groups": groups, "rounds": [], "ties": [], "participants": participants}
    labels = list(rounds)
    page = min(max(page, 1), len(labels))
    current = labels[page - 1]
    ties = rounds[current]
    ids = {
        tie.id: [
            uuid5(host, f"{resource}:{tie.id}:{leg}")
            for leg in range(1, (1 if tie.neutral else 2) + 1)
        ]
        for tie in ties
    }
    plans = list(
        (
            await session.scalars(
                select(FixturePlan).where(
                    FixturePlan.id.in_([key for keys in ids.values() for key in keys])
                )
            )
        ).all()
    )
    events = {
        entry.id: match_event(entry, zone)
        for entry in await describe_matches(session, club.id, plans)
    }
    result = [
        {
            "id": tie.id,
            "neutral": tie.neutral,
            "status": tie.status,
            "legs": [events[key] for key in ids[tie.id] if key in events],
        }
        for tie in ties
    ]
    return {
        "zone": zone,
        "groups": groups,
        "active_id": active_id,
        "participants": participants,
        "rounds": labels,
        "page": page,
        "ties": result,
    }
