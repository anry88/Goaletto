"""Read-only match playback from committed ticks and stages."""

from collections import Counter
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import aliased

from goaletto.application.game_actions import PermissionDenied
from goaletto.application.live_commands import command_window
from goaletto.domain.clock import MatchClock
from goaletto.domain.match_codec import restore_state
from goaletto.domain.match_types import TeamState
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import (
    Club,
    Fixture,
    Manager,
    Match,
    MatchRecovery,
    MatchStage,
    MatchTick,
    OwnershipPeriod,
)

CLOCK = MatchClock()
TICK_SECONDS = CLOCK.tick_seconds
MINUTES_PER_TICK = CLOCK.game_minutes_per_tick
PHASE_STAGES = {
    "started": (0, 0, "first_half"),
    "second_half": (31, 45, "second_half"),
    "extra_first": (61, 90, "extra_first_half"),
    "extra_second": (71, 105, "extra_second_half"),
}
END_PHASES = {
    "half_time": "half_time",
    "extra_time_announced": "extra_break",
    "extra_half_time": "extra_half_time",
    "penalties_started": "penalties",
    "full_time": "full_time",
    "match_abandoned": "abandoned",
}
COMMAND_EVENTS = frozenset({"substitution", "tactic", "instruction", "mentality"})
PUBLIC_EVENTS = frozenset(
    {
        *END_PHASES,
        "second_half_started",
        "extra_time_started",
        "extra_second_half_started",
        "goal",
        "save",
        "wide",
        "post",
        "interception",
        "corner",
        "throw_in",
        "direct_free_kick",
        "penalty_awarded",
        "foul",
        "yellow",
        "red",
        "injury",
        "substitution",
        "automatic_substitution",
        "emergency_goalkeeper",
        "replacement_unavailable",
        "tactic",
        "instruction",
        "mentality",
        "penalty_scored",
        "penalty_missed",
    }
)


def _timestamp(when: datetime | None) -> str | None:
    return when.isoformat() if when else None


def _team(team: TeamState) -> list[dict[str, str]]:
    names = {p.id: p.name for p in team.snapshot.players}
    return [
        {"id": str(slot.player_id), "name": names[slot.player_id], "position": slot.position}
        for slot in team.lineup
    ]


def _events(
    events: list[dict[str, Any]],
    names: dict[str, str],
    own_side: str,
    frame_id: str,
    minute_start: int,
    duration: int,
) -> list[dict[str, Any]]:
    public = [event for event in events if event.get("kind") in PUBLIC_EVENTS]
    counts = Counter(event["minute"] for event in public)
    seen: Counter[int] = Counter()
    result = []
    tick_seconds = TICK_SECONDS // MINUTES_PER_TICK
    for i, event in enumerate(public):
        kind, minute = event["kind"], event["minute"]
        seen[minute] += 1
        if not duration or (minute == minute_start and kind in COMMAND_EVENTS):
            offset = 0
        elif kind in END_PHASES:
            offset = duration * 1000
        elif kind in {"penalty_scored", "penalty_missed"}:
            offset = duration * 800  # Leave time for the setup and the last kick before full time.
        else:
            segment = max(0, min(minute - minute_start - 1, MINUTES_PER_TICK - 1))
            seconds = segment * tick_seconds + tick_seconds * seen[minute] / (counts[minute] + 1)
            offset = min(duration * 1000, int(1000 * seconds))
        row = {
            "id": event.get("id") or f"{frame_id}:event:{i}",
            "kind": kind,
            "minute": minute,
            "offset_ms": offset,
            "side": event.get("side"),
        }
        for key in ("player_id", "other_player_id", "assist_player_id"):
            person = event.get(key)
            if person is not None and person in names:
                row[key] = person
                row[key.removesuffix("_id") + "_name"] = names[person]
        if event.get("side") == own_side and kind in {"tactic", "instruction", "mentality"}:
            row["detail"] = event.get("detail")
        if kind in {"goal", "save", "wide", "post"} and event.get("detail") in {
            "free_kick",
            "penalty",
        }:
            row["restart"] = event["detail"]
        result.append(row)
    return result


def playback(
    ticks: list[MatchTick],
    stages: list[MatchStage],
    *,
    started_at: datetime,
    finished_at: datetime | None,
    final_phase: str,
    names: dict[str, str],
    own_side: str,
) -> list[dict[str, Any]]:
    parts: list[tuple[int, str, str, str | None, datetime, int, int, list[dict[str, Any]]]] = []
    for tick in ticks:
        base = (tick.tick_number - 1) * MINUTES_PER_TICK
        parts.append(
            (
                tick.tick_number * 2,
                f"tick:{tick.tick_number}",
                "tick",
                None,
                tick.committed_at,
                base,
                tick.game_minute,
                tick.events,
            )
        )
    for stage in stages:
        if stage.stage in PHASE_STAGES:
            order, minute, stage_phase = PHASE_STAGES[stage.stage]
            parts.append(
                (
                    order,
                    f"stage:{stage.stage}",
                    "stage",
                    stage_phase,
                    stage.occurred_at,
                    minute,
                    minute,
                    stage.events,
                )
            )
        elif stage.stage.startswith("penalty:"):
            number = int(stage.stage.split(":")[1])
            minute = stage.events[0]["minute"] if stage.events else 120
            parts.append(
                (
                    80 + number,
                    f"stage:{stage.stage}",
                    "penalty",
                    "penalties",
                    stage.occurred_at,
                    minute,
                    minute,
                    stage.events,
                )
            )
    if not any(part[0] == 0 for part in parts):
        parts.append((0, "stage:started", "stage", "first_half", started_at, 0, 0, []))
    completed = next((stage for stage in stages if stage.stage in {"finished", "abandoned"}), None)
    terminal_at = completed.occurred_at if completed else finished_at
    if terminal_at:
        minute = ticks[-1].game_minute if ticks else 0
        parts.append(
            (10**9, f"stage:{final_phase}", "stage", final_phase, terminal_at, minute, minute, [])
        )

    possession = {f"tick:{tick.tick_number}": tick.home_possession_bps for tick in ticks}
    timeline: list[dict[str, Any]] = []
    play_until = started_at
    for _, key, kind, part_phase, at, start, end, events in sorted(parts):
        play_from = max(at, play_until)
        duration = (
            max(0, end - start) * (TICK_SECONDS // MINUTES_PER_TICK)
            if kind == "tick"
            else 3
            if kind == "penalty"
            else 0
        )
        play_until = play_from + timedelta(seconds=duration)
        timeline.append(
            {
                "cursor": len(timeline) + 1,
                "id": key,
                "kind": kind,
                "phase": part_phase,
                "committed_at": _timestamp(at),
                "play_from": _timestamp(play_from),
                "play_until": _timestamp(play_until),
                "from_minute": start,
                "to_minute": end,
                "home_possession_bps": possession.get(key),
                "events": _events(events, names, own_side, key, start, duration),
            }
        )
    return timeline


async def load_live(
    database: Database,
    telegram_id: int,
    fixture_id: UUID,
    at: datetime,
    after: int,
) -> dict[str, Any]:
    home, away = aliased(Club), aliased(Club)
    async with database.read_transaction() as session:
        club = aliased(Club)
        query = (
            select(
                Fixture,
                Match,
                home.name,
                home.kit_primary,
                home.kit_secondary,
                away.name,
                away.kit_primary,
                away.kit_secondary,
                club.id,
                OwnershipPeriod.id,
            )
            .select_from(Manager)
            .join(OwnershipPeriod, Manager.id == OwnershipPeriod.manager_id)
            .join(club, club.id == OwnershipPeriod.club_id)
            .join(Fixture, or_(Fixture.home_club_id == club.id, Fixture.away_club_id == club.id))
            .join(home, home.id == Fixture.home_club_id)
            .join(away, away.id == Fixture.away_club_id)
            .outerjoin(Match, Match.fixture_id == Fixture.id)
            .where(
                Manager.telegram_id == telegram_id,
                club.owner_telegram_id == telegram_id,
                OwnershipPeriod.ended_at.is_(None),
                OwnershipPeriod.claimed_at <= at,
                OwnershipPeriod.expires_at > at,
                Fixture.id == fixture_id,
            )
        )
        row = (await session.execute(query)).one_or_none()
        if row is None:
            raise PermissionDenied("Match playback is unavailable")
        fixture, match, h_name, h_kit, h_alt, a_name, a_kit, a_alt, club_id, owner_id = row
        own_side = "home" if club_id == fixture.home_club_id else "away"
        began = fixture.actual_start_at is not None and fixture.actual_start_at <= at
        status = fixture.status if began or fixture.status == "cancelled" else "scheduled"
        future_finish = fixture.actual_finish_at is not None and fixture.actual_finish_at > at
        if began and future_finish:
            status = "live"
        result: dict[str, Any] = {
            "fixture_id": str(fixture.id),
            "ownership_id": str(owner_id),
            "own_side": own_side,
            "competition": fixture.competition,
            "scheduled_at": _timestamp(fixture.scheduled_start_at),
            "started_at": _timestamp(fixture.actual_start_at) if began else None,
            "now": _timestamp(at),
            "status": status,
            "teams": {
                "home": {"name": h_name, "colors": [h_kit, h_alt]},
                "away": {"name": a_name, "colors": [a_kit, a_alt]},
            },
            "replay_available": False,
            "cursor": 0,
            "frames": [],
            "snapshot": None,
            "window": None,
            "stalled": False,
        }
        if not began or match is None:
            return {**result, "reset": after != 0, "revision": f"{fixture.id}:{status}"}
        assert fixture.actual_start_at is not None
        ticks = list(
            (
                await session.scalars(
                    select(MatchTick)
                    .where(MatchTick.match_id == match.id, MatchTick.committed_at <= at)
                    .order_by(MatchTick.tick_number)
                )
            ).all()
        )
        stages = list(
            (
                await session.scalars(
                    select(MatchStage).where(
                        MatchStage.match_id == match.id, MatchStage.occurred_at <= at
                    )
                )
            ).all()
        )
        initial = restore_state(match.starting_snapshot)
        names = {
            str(p.id): p.name
            for team in (initial.home, initial.away)
            for p in team.snapshot.players
        }
        finished = fixture.actual_finish_at
        timeline = playback(
            ticks,
            stages,
            started_at=fixture.actual_start_at,
            finished_at=finished if finished is not None and finished <= at else None,
            final_phase="abandoned" if status == "abandoned" else "full_time",
            names=names,
            own_side=own_side,
        )
        reset = after > len(timeline)
        first = after == 0 or reset
        target, halftime, deadline, opened = (
            command_window(match, fixture, match.phase, match.completed_tick, at)
            if not future_finish and (ticks[-1].tick_number if ticks else 0) == match.completed_tick
            else (None, False, None, False)
        )
        result["teams"]["home"]["name"] = initial.home.snapshot.name
        result["teams"]["away"]["name"] = initial.away.snapshot.name
        position = next(
            (
                frame["cursor"]
                for frame in reversed(timeline)
                if frame["play_from"] <= at.isoformat()
            ),
            0,
        )
        possession = None
        if ticks and ticks[-1].tick_number == match.completed_tick and not future_finish:
            home_units = match.state["home"]["stats"]["possession_units"]
            away_units = match.state["away"]["stats"]["possession_units"]
            if home_units + away_units:
                possession = {
                    "home_bps": round(home_units * 10000 / (home_units + away_units)),
                    "through_minute": ticks[-1].game_minute,
                }
        recovery = (
            await session.execute(
                select(MatchRecovery.id, MatchRecovery.recovered_at, MatchRecovery.next_due_at)
                .where(MatchRecovery.match_id == match.id, MatchRecovery.recovered_at <= at)
                .order_by(MatchRecovery.recovered_at.desc(), MatchRecovery.id.desc())
                .limit(1)
            )
        ).one_or_none()
        return {
            **result,
            "match_id": str(match.id),
            "phase": match.phase if not future_finish else None,
            "revision": f"{match.id}:{len(timeline)}:{status}:{_timestamp(match.next_due_at)}",
            "replay_available": True,
            "reset": reset,
            "cursor": len(timeline),
            "frames": timeline if first else timeline[after:],
            "snapshot": {"home": _team(initial.home), "away": _team(initial.away)}
            if first
            else None,
            "position": position,
            "possession": possession,
            "next_due": _timestamp(match.next_due_at) if not future_finish else None,
            "paused_at": _timestamp(match.paused_at) if status == "paused" else None,
            "recovery": {
                "id": str(recovery.id),
                "at": _timestamp(recovery.recovered_at),
                "next_due": _timestamp(recovery.next_due_at),
            }
            if recovery
            else None,
            "stalled": status == "live"
            and match.next_due_at is not None
            and at >= match.next_due_at + timedelta(seconds=15),
            "window": {
                "target_tick": target,
                "halftime": halftime,
                "deadline": _timestamp(deadline),
                "open": opened,
            }
            if target is not None
            else None,
        }
