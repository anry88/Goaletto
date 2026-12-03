from datetime import UTC, datetime, timedelta
from uuid import UUID

from goaletto.application.match_runtime import event_documents
from goaletto.application.match_simulation import demo_match
from goaletto.domain.match_engine import advance_tick, start_second_half
from goaletto.infrastructure.models import MatchStage, MatchTick
from goaletto.miniapp.live import playback


def test_playback_preserves_committed_order_and_delays_the_final_boundary():
    kickoff = datetime(2026, 11, 30, 12, tzinfo=UTC)
    state = demo_match(7)
    ticks = []
    stages = []
    for n in range(1, 31):
        if n == 16:
            resumed = start_second_half(state)
            state = resumed.state
            stages.append(
                MatchStage(
                    stage="second_half",
                    occurred_at=kickoff + timedelta(minutes=18),
                    events=event_documents(resumed.events),
                )
            )
        result = advance_tick(state, n)
        state = result.state
        ticks.append(
            MatchTick(
                tick_number=n,
                game_minute=state.game_minute,
                committed_at=kickoff + timedelta(minutes=n + (3 if n > 15 else 0)),
                events=event_documents(result.events),
                home_possession_bps=list(result.home_possession_bps),
            )
        )
    names = {str(p.id): p.name for team in (state.home, state.away) for p in team.snapshot.players}
    args = {"started_at": kickoff, "final_phase": "full_time", "names": names, "own_side": "home"}
    first = playback(ticks[:1], [], finished_at=None, **args)
    final = playback(ticks, stages, finished_at=kickoff + timedelta(minutes=33), **args)

    assert first == final[:2]
    possession = [
        basis_points for frame in final for basis_points in frame["home_possession_bps"] or []
    ]
    assert len(possession) == state.game_minute == 90
    assert sum(possession) == state.home.stats.possession_units
    assert sum(10000 - value for value in possession) == state.away.stats.possession_units
    assert first[0]["play_from"] == kickoff.isoformat()
    assert first[1]["play_from"] == (kickoff + timedelta(minutes=1)).isoformat()
    assert first[1]["play_until"] == (kickoff + timedelta(minutes=2)).isoformat()
    assert final[16]["id"] == "stage:second_half"
    assert final[-1]["play_from"] == (kickoff + timedelta(minutes=34)).isoformat()
    assert [frame["cursor"] for frame in final] == list(range(1, len(final) + 1))
    goals = [
        (event["minute"], event["side"])
        for frame in final
        for event in frame["events"]
        if event["kind"] == "goal"
    ]
    assert goals == [(74, "away"), (87, "home"), (88, "away")]


def test_playback_starts_after_delayed_commit_and_keeps_tactics_private():
    kickoff = datetime(2026, 11, 30, 12, tzinfo=UTC)
    delayed = kickoff + timedelta(minutes=2)
    tick = MatchTick(
        tick_number=1,
        game_minute=3,
        committed_at=delayed,
        events=[
            {
                "id": str(UUID(int=1)),
                "kind": "tactic",
                "minute": 1,
                "side": "away",
                "detail": "pressing",
            },
            {
                "id": str(UUID(int=2)),
                "kind": "tactic",
                "minute": 1,
                "side": "home",
                "detail": "counter",
            },
            {"id": str(UUID(int=3)), "kind": "engine_internal", "minute": 2, "detail": "private"},
        ],
    )
    _, document = playback(
        [tick],
        [],
        started_at=kickoff,
        finished_at=None,
        final_phase="full_time",
        names={},
        own_side="home",
    )
    assert document["play_from"] == delayed.isoformat()
    assert document["home_possession_bps"] is None
    assert len(document["events"]) == 2
    away, home = document["events"]
    assert "detail" not in away and home["detail"] == "counter"
    assert away["offset_ms"] < home["offset_ms"]


def test_deciding_penalty_leaves_time_for_setup_and_finishes_before_full_time():
    kickoff = datetime(2026, 11, 30, 12, tzinfo=UTC)
    committed = kickoff + timedelta(minutes=47)
    stage = MatchStage(
        stage="penalty:10",
        occurred_at=committed,
        events=[
            {"kind": "penalty_missed", "minute": 120, "side": "away"},
            {"kind": "full_time", "minute": 120},
        ],
    )
    _, penalty, final = playback(
        [],
        [stage],
        started_at=kickoff,
        finished_at=committed,
        final_phase="full_time",
        names={},
        own_side="home",
    )
    assert penalty["phase"] == "penalties"
    kick, whistle = penalty["events"]
    assert (kick["kind"], kick["offset_ms"]) == ("penalty_missed", 2400)
    assert whistle["offset_ms"] == 3000
    assert final["play_from"] == penalty["play_until"]


def test_new_engine_broadcasts_direct_restarts_and_measured_possession():
    from dataclasses import replace

    from goaletto.domain.match_codec import restore_state, state_document
    from goaletto.domain.match_engine import start_match
    from goaletto.domain.match_types import BALL_PLAY_ENGINE_VERSION, CoachSnapshot

    old = demo_match(3)
    state = start_match(
        old.match_id,
        old.seed,
        replace(old.home.snapshot, coach=CoachSnapshot(None)),
        replace(old.away.snapshot, coach=CoachSnapshot(None)),
        engine_version=BALL_PLAY_ENGINE_VERSION,
    )
    kickoff = datetime(2026, 12, 3, 12, tzinfo=UTC)
    ticks = []
    stages = []
    for n in range(1, 31):
        if n == 16:
            half = start_second_half(state)
            state = half.state
            stages.append(
                MatchStage(
                    stage="second_half",
                    occurred_at=kickoff + timedelta(minutes=18),
                    events=event_documents(half.events),
                )
            )
        result = advance_tick(state, n)
        state = restore_state(state_document(result.state))
        assert state == result.state
        ticks.append(
            MatchTick(
                tick_number=n,
                game_minute=state.game_minute,
                committed_at=kickoff + timedelta(minutes=n + (3 if n > 15 else 0)),
                events=event_documents(result.events),
                home_possession_bps=list(result.home_possession_bps),
            )
        )
    names = {str(p.id): p.name for team in (state.home, state.away) for p in team.snapshot.players}
    frames = playback(
        ticks,
        stages,
        started_at=kickoff,
        finished_at=kickoff + timedelta(minutes=33),
        final_phase="full_time",
        names=names,
        own_side="home",
    )
    possession = [value for frame in frames for value in frame["home_possession_bps"] or []]
    assert len(possession) == 90 and len(set(possession)) > 3
    assert all(0 <= value <= 10000 and value % 1000 == 0 for value in possession)
    assert sum(possession) == state.home.stats.possession_units

    events = [event for frame in frames for event in frame["events"]]
    assert {"throw_in", "wide"} <= {event["kind"] for event in events}
    for restart, announcement in (
        ("free_kick", "direct_free_kick"),
        ("penalty", "penalty_awarded"),
    ):
        indices = [i for i, event in enumerate(events) if event["kind"] == announcement]
        assert indices
        for i in indices:
            signal, shot = events[i : i + 2]
            assert shot["restart"] == restart and shot["kind"] in {"goal", "save", "wide", "post"}
            assert (shot["side"], shot["minute"]) == (signal["side"], signal["minute"])
            assert shot["offset_ms"] > signal["offset_ms"]
            assert "assist_player_id" not in shot


def test_tick_commands_precede_the_first_minute_even_with_multiple_changes():
    kickoff = datetime(2026, 12, 3, 12, tzinfo=UTC)
    tick = MatchTick(
        tick_number=2,
        game_minute=6,
        committed_at=kickoff + timedelta(minutes=2),
        events=[
            {"kind": "substitution", "minute": 3, "side": "home"},
            {"kind": "mentality", "minute": 3, "side": "home"},
            {"kind": "wide", "minute": 4, "side": "home"},
        ],
    )
    _, frame = playback(
        [tick],
        [],
        started_at=kickoff,
        finished_at=None,
        final_phase="full_time",
        names={},
        own_side="home",
    )
    assert [e["offset_ms"] for e in frame["events"]] == [0, 0, 10000]
