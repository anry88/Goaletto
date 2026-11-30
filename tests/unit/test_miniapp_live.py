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
