"""Manager-facing documents for the command forms, excluding hidden game state."""

from dataclasses import fields
from datetime import UTC, date, datetime, time
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import (
    academy,
    candidates,
    club_country,
    club_rename,
    friendly,
    history,
    lineup,
    live_commands,
    market,
    notification_preferences,
    scouting,
    stadium,
    training,
    training_reports,
)
from goaletto.application.game_actions import PermissionDenied, owned_club
from goaletto.application.training_staff import staff_roster
from goaletto.domain.finances import (
    SCOUT_SEARCH_DAYS,
    STADIUM_CAPACITIES,
    STADIUM_PRICES,
    scout_mission_fee,
)
from goaletto.domain.lineup import (
    ATT_POSITIONS,
    DEF_POSITIONS,
    FORMATION_SLOTS,
    MAX_BENCH_PLAYERS,
    MID_POSITIONS,
)
from goaletto.domain.match_types import Instruction, Mentality
from goaletto.domain.stadium import stadium_level
from goaletto.domain.staff_effects import POLICY as LEGACY_TRAINING_STAFF_POLICY
from goaletto.domain.training import LEGACY_SPECIALISTS, SPECIALISTS, Focus, Intensity
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import (
    Manager,
    PaySupportRequest,
    Person,
    Player,
    StarOrder,
    StarPayment,
    TrainingPlan,
)
from goaletto.miniapp.auth import read_actor
from goaletto.miniapp.commands import JSON_VALUE
from goaletto.miniapp.finance import finance_read
from goaletto.miniapp.squad import match_portrait
from goaletto.presentation.person_names import person_name

TRAINING_HISTORY_PAGE_SIZE = 10
PUBLIC_MATCH_PLAYER = (
    "person_id",
    "name",
    "country_code",
    "age",
    "position",
    "started",
    "appeared",
    "minutes",
    "goals",
    "assists",
    "saves",
    "yellows",
    "sent_off",
    "injured",
    "player_of_match",
)


def _take(row: object | None, *names: str) -> dict[str, Any] | None:
    if row is None:
        return None
    return {name: getattr(row, name) for name in names}


def _document(row: Any, *omitted: str) -> dict[str, Any]:
    return {f.name: getattr(row, f.name) for f in fields(row) if f.name not in omitted}


def _training_plan(plan: TrainingPlan | None) -> dict[str, Any] | None:
    data = _take(plan, "id", "status", "focus", "intensity", "due_at", "executor_id", "week_start")
    if data is not None and plan is not None and plan.status == "cancelled":
        data["reason"] = plan.results[0].get("reason") if plan.results else None
    return data


async def _training_editor(
    session: AsyncSession,
    club_id: UUID,
    screen: training.TrainingScreen,
    manager: Manager | None,
    now: datetime,
) -> dict[str, Any]:
    roster = await staff_roster(session, club_id, now)
    plan = screen.plan
    pinned: dict[str, Any] | None = None
    if plan is not None and plan.staff_snapshot:
        focus = Focus(plan.focus)
        specialist = (
            LEGACY_SPECIALISTS
            if plan.staff_snapshot.get("policy") == LEGACY_TRAINING_STAFF_POLICY
            else SPECIALISTS
        ).get(focus, "head_coach")
        pinned = plan.staff_snapshot.get("roles", {}).get(specialist)
    ids = {UUID(row["person_id"]) for row in roster.values()}
    if pinned:
        ids.add(UUID(pinned["person_id"]))
    coaches = {
        person_id: name
        for person_id, name in (
            await session.execute(select(Person.id, Person.name).where(Person.id.in_(ids)))
        ).all()
    }
    preferred = training.preferred_training_time(screen.week_start, manager)
    eligible = await session.scalars(
        select(Player.person_id).where(
            Player.person_id.in_([m.id for m in screen.members]),
            (Player.injured_until.is_(None))
            | (Player.injured_until <= max(now, screen.week_start)),
        )
    )
    editable = (
        plan is None
        or plan.status == "cancelled"
        or (plan.status == "scheduled" and now < plan.due_at)
    )
    return {
        **_document(screen, "plan", "last_result"),
        "plan": _training_plan(plan),
        "last_result": _training_plan(screen.last_result),
        "selection_due_at": preferred,
        "preferred_kickoff_minute": manager.preferred_kickoff_minute if manager else None,
        "can_select": editable and not screen.blocked and preferred > now,
        "can_cancel": bool(plan and plan.status == "scheduled" and now < plan.due_at),
        "eligible_executors": list(eligible),
        "intensities": tuple(Intensity),
        "pinned_coach": coaches.get(UUID(pinned["person_id"])) if pinned else None,
        "focus_options": [
            {
                "focus": focus,
                "role": role,
                "coach": coaches.get(UUID(roster[role]["person_id"])) if role in roster else None,
                "available": focus in screen.available,
            }
            for focus in Focus
            for role in (SPECIALISTS.get(focus, "head_coach"),)
        ],
    }


async def load_form(
    database: Database,
    telegram_id: int,
    now: datetime,
    resource: str,
    *,
    page: int = 0,
    day: date | None = None,
    query: str = "",
    object_id: UUID | None = None,
) -> dict[str, Any]:
    async with database.transaction() as session:
        actor = await read_actor(session, telegram_id, now)
        match resource:
            case "lineup":
                editor = await lineup.load_lineup(session, actor, editor=True)
                manager = await session.get(Manager, actor.manager_id)
                value = {
                    **_document(editor),
                    "formations": FORMATION_SLOTS,
                    "position_rows": (
                        sorted(ATT_POSITIONS),
                        sorted(MID_POSITIONS),
                        sorted(DEF_POSITIONS),
                        ["GK"],
                    ),
                    "bench_limit": MAX_BENCH_PLAYERS,
                    "allowed_mentalities": tuple(Mentality),
                    "live_instructions": tuple(Instruction),
                    "timezone_name": manager.timezone_name if manager else "UTC",
                }
            case "training":
                requested = datetime.combine(day, time.min, tzinfo=UTC) if day else None
                training_screen = await training.load_training(
                    session, actor, record=False, day=requested
                )
                _, club = await owned_club(session, actor)
                value = await _training_editor(
                    session,
                    club.id,
                    training_screen,
                    await session.get(Manager, actor.manager_id),
                    now,
                )
            case "market":
                market_screen = await market.load_market(session, actor, page, record=False)
                value = _document(market_screen, "items", "sell_candidates")
                value["items"] = [
                    {
                        "auction": _take(
                            item.auction, "id", "person_id", "status", "ends_at", "initial_price"
                        ),
                        "player": _take(item.person, "id", "name", "age", "country_code"),
                        "seller": item.seller_name,
                        "highest": _take(item.highest, "amount"),
                        "price": str(
                            item.highest.amount if item.highest else item.auction.initial_price
                        ),
                    }
                    for item in market_screen.items
                ]
                value["sell_candidates"] = [
                    _take(person, "id", "name", "age")
                    for _, person in market_screen.sell_candidates
                ]
            case "academy":
                academy_screen = await academy.load_academy(session, actor, record=False)
                value = _document(academy_screen, "candidates")
                value["candidates"] = [
                    _document(item, "caps") for item in academy_screen.candidates
                ]
            case "scout":
                scout_screen = await scouting.load_scout(session, actor, record=False)
                value = _document(scout_screen, "scout", "missions", "findings")
                value["scout"] = _take(scout_screen.scout, "id", "name")
                value["missions"] = [
                    _take(item, "id", "status", "position", "due_at")
                    for item in scout_screen.missions
                ]
                value["findings"] = [
                    {
                        "person": _take(item.person, "id", "name", "age", "country_code"),
                        "position": item.player.position,
                        "terms": _take(item.offer, "fee", "cycle_rate", "signed_at", "declined_at"),
                    }
                    for item in scout_screen.findings
                ]
                value["search_fees"] = {
                    str(days): str(scout_mission_fee(scout_screen.skill, days))
                    for days in SCOUT_SEARCH_DAYS
                    if scout_screen.scout is not None
                }
            case "staff" | "free-agents" | "staff-market":
                staff_screen = (
                    await candidates.load_club_staff(session, actor, record=False)
                    if resource == "staff"
                    else await candidates.load_candidates(
                        session,
                        actor,
                        "player" if resource == "free-agents" else "staff",
                        record=False,
                        refresh_supply=False,
                    )
                )
                value = _document(staff_screen, "items")
                value["items"] = [
                    {
                        "person": _take(item.person, "id", "name", "age", "country_code"),
                        "offer": _take(item.offer, "kind", "profile", "fee", "weekly_rate"),
                        **_document(item, "person", "offer"),
                    }
                    for item in staff_screen.items
                ]
            case "stadium":
                stadium_screen = await stadium.load_stadium(session, actor, record=False)
                value = _document(stadium_screen, "expansion")
                value["expansion"] = _take(
                    stadium_screen.expansion, "id", "status", "to_capacity", "due_at", "cost"
                )
                level = stadium_level(stadium_screen.capacity)
                value["next_expansion"] = (
                    {"capacity": STADIUM_CAPACITIES[level], "cost": str(STADIUM_PRICES[level])}
                    if stadium_screen.expansion is None and level < len(STADIUM_CAPACITIES)
                    else None
                )
            case "finances" | "finance-cycles" | "finance-cycle":
                value = await finance_read(session, actor, resource, page=page, object_id=object_id)
            case "friendly":
                value = _document(await friendly.load_friendly_screen(session, actor, record=False))
            case "friendly-dates":
                value = {"days": await friendly.challenge_days(session, actor)}
            case "friendly-opponents":
                if day is None or len(query) > 80:
                    raise ValueError("Opponent search requires a date and a short query")
                value = {
                    "opponents": await friendly.challenge_opponents(session, actor, day, query)
                }
            case "settings":
                value = _document(
                    await notification_preferences.get_settings(session, actor),
                    "manager_id",
                    "telegram_id",
                )
            case "country":
                value = _document(await club_country.screen(session, actor, record=False))
            case "rename":
                value = _document(await club_rename.screen(session, actor))
            case "training-history":
                owner, club = await owned_club(session, actor)
                plans = (
                    await session.scalars(
                        select(TrainingPlan)
                        .where(
                            TrainingPlan.club_id == club.id,
                            TrainingPlan.ownership_id == owner.id,
                            TrainingPlan.status.in_(("applied", "cancelled")),
                        )
                        .order_by(TrainingPlan.week_start.desc(), TrainingPlan.id)
                        .offset(page * TRAINING_HISTORY_PAGE_SIZE)
                        .limit(TRAINING_HISTORY_PAGE_SIZE + 1)
                    )
                ).all()
                value = {
                    "page": page,
                    "has_next": len(plans) > TRAINING_HISTORY_PAGE_SIZE,
                    "entries": [
                        _training_plan(plan) for plan in plans[:TRAINING_HISTORY_PAGE_SIZE]
                    ],
                }
            case "training-report" if object_id is not None:
                owner, club = await owned_club(session, actor)
                plan = await session.get(TrainingPlan, object_id)
                if (
                    plan is None
                    or plan.status not in {"applied", "cancelled"}
                    or plan.club_id != club.id
                    or plan.ownership_id != owner.id
                ):
                    raise PermissionDenied("Training report unavailable")
                manager = await session.get(Manager, actor.manager_id)
                value = {
                    **_document(await training_reports.report_details(session, plan)),
                    "due_at": plan.due_at,
                    "applied_at": plan.applied_at,
                    "zone": manager.timezone_name if manager else "UTC",
                }
            case "stars":
                orders = (
                    await session.scalars(
                        select(StarOrder)
                        .where(StarOrder.payer_id == telegram_id)
                        .order_by(StarOrder.created_at.desc(), StarOrder.id)
                        .offset(page * 10)
                        .limit(11)
                    )
                ).all()
                payments = (
                    await session.scalars(
                        select(StarPayment)
                        .where(StarPayment.payer_id == telegram_id)
                        .order_by(StarPayment.received_at.desc(), StarPayment.id)
                        .offset(page * 10)
                        .limit(11)
                    )
                ).all()
                support = (
                    await session.scalars(
                        select(PaySupportRequest).where(
                            PaySupportRequest.payer_id == telegram_id,
                            PaySupportRequest.payment_id.in_([payment.id for payment in payments]),
                        )
                    )
                ).all()
                by_payment = {row.payment_id: row for row in support}
                value = {
                    "page": page,
                    "has_next": len(orders) > 10 or len(payments) > 10,
                    "orders": [
                        _take(row, "id", "product", "amount", "status", "expires_at")
                        for row in orders[:10]
                    ],
                    "payments": [
                        {
                            **(
                                _take(row, "id", "product", "amount", "received_at", "refunded_at")
                                or {}
                            ),
                            "support": _take(by_payment.get(row.id), "id", "status"),
                        }
                        for row in payments[:10]
                    ],
                }
            case "history":
                value = _document(
                    await history.get_club_results(
                        session,
                        actor,
                        page or 1,
                        season_id=object_id,
                        record=False,
                        allow_unavailable_reports=True,
                    )
                )
            case "report" if object_id is not None:
                report = await history.get_match_report(session, actor, object_id, record=False)
                value = _document(
                    report, "home_lineup", "away_lineup", "state_hash", "neutral_venue"
                )
                for side, club_id in (("home", report.home_club_id), ("away", report.away_club_id)):
                    playing = getattr(report, f"{side}_lineup")
                    value[f"{side}_lineup"] = [
                        _document(player)
                        if club_id == report.owned_club_id
                        else _take(player, *PUBLIC_MATCH_PLAYER)
                        for player in playing
                        if club_id == report.owned_club_id
                        or player.started
                        or player.appeared
                        or player.energy_bps is not None
                    ]
            case "match-player" if object_id is not None:
                person_id = UUID(query)
                report = await history.get_match_report(session, actor, object_id, record=False)
                for club_id, team_name, members in (
                    (report.home_club_id, report.home_name, report.home_lineup),
                    (report.away_club_id, report.away_name, report.away_lineup),
                ):
                    own = club_id == report.owned_club_id
                    player = next(
                        (
                            p
                            for p in members
                            if p.person_id == person_id
                            and (own or p.started or p.appeared or p.energy_bps is not None)
                        ),
                        None,
                    )
                    if player is not None:
                        value = {
                            "player": (
                                _document(player) if own else _take(player, *PUBLIC_MATCH_PLAYER)
                            ),
                            "name": person_name(player),
                            "club": team_name,
                            "date": report.scheduled_start_at,
                            "is_own": own,
                            "portrait_png": await match_portrait(session, club_id, player),
                        }
                        break
                else:
                    raise PermissionDenied("Player is not available for this match")
            case "player-history" if object_id is not None:
                value = _document(
                    await history.get_player_matches(
                        session, actor, object_id, page or 1, record=False
                    )
                )
            case "seasons":
                value = _document(
                    await history.get_club_seasons_page(session, actor, page or 1, record=False)
                )
            case "standings":
                if object_id is None:
                    seasons = await history.get_club_seasons_page(session, actor, 1, record=False)
                    object_id = seasons.entries[0].season_id if seasons.entries else None
                if object_id is None:
                    value = {"table": []}
                else:
                    archive = await history.get_season_archive(
                        session, actor, object_id, record=False
                    )
                    value = _document(archive, "table")
                    value["table"] = [
                        {**_document(row), "points": row.points} for row in archive.table
                    ]
            case "live-controls":
                live_controls_screen = await live_commands.load_live_screen(
                    session, actor, record=False
                )
                value = _document(
                    live_controls_screen,
                    "state",
                    "projected",
                    "commentary",
                    "vip_clubs",
                    "next_fixture",
                )
                if live_controls_screen.state is not None:
                    team = (
                        live_controls_screen.state.home
                        if live_controls_screen.side.value == "home"
                        else live_controls_screen.state.away
                    )
                    value["players"] = [
                        _take(player, "id", "name", "position") for player in team.snapshot.players
                    ]
            case _:
                raise LookupError("Unknown resource")
    serialized: dict[str, Any] = JSON_VALUE.dump_python(value, mode="json")
    return serialized
