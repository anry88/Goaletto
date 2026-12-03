"""Compare archived matches offline from a pg_restore COPY stream (no DB connection)."""

import argparse
import json
import re
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from uuid import UUID

from goaletto.application.match_runtime import domain_command, event_documents
from goaletto.domain.clock import MatchPhase
from goaletto.domain.knockout_match import BREAK_PHASES, advance_penalty, start_extra_half
from goaletto.domain.match_codec import restore_state, state_hash
from goaletto.domain.match_engine import advance_tick, start_match, start_second_half
from goaletto.domain.match_types import MatchCommand, MatchState, TickResult
from goaletto.infrastructure.models import AcceptedCommand

COPY = re.compile(r"COPY public\.(\w+) \((.*)\) FROM stdin;\n")
ESCAPES = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v", "\\": "\\"}
TABLES = {"matches", "match_ticks", "match_stages", "match_results", "accepted_commands"}
TERMINAL = {MatchPhase.FULL_TIME, MatchPhase.ABANDONED}


def rows(path):
    table, columns = None, []
    with path.open(encoding="utf-8") as source:
        for line in source:
            if not table and (header := COPY.fullmatch(line)):
                table, column_names = header.groups()
                columns = column_names.split(", ")
            elif line == "\\.\n":
                table = None
            elif table in TABLES:
                raw = line.removesuffix("\n").split("\t")
                if len(raw) != len(columns):
                    raise ValueError(f"Incomplete COPY row in {table}")
                values = [
                    None
                    if cell == "\\N"
                    else re.sub(r"\\(.)", lambda m: ESCAPES[m[1]], cell)
                    if "\\" in cell
                    else cell
                    for cell in raw
                ]
                yield table, dict(zip(columns, values, strict=True))


@dataclass
class Archive:
    match: dict
    result: dict
    checkpoints: dict
    commands: dict[str, tuple[MatchCommand, ...]]


def rank(match):
    home, away = int(match["home_goals"]), int(match["away_goals"])
    return (-max(home, away) - abs(home - away) / 2, -home - away, match["match_id"])


def load(path, population):
    results, versions, with_commands = {}, {}, set()
    for table, row in rows(path):
        if table == "match_results":
            results[row["match_id"]] = row
        elif table == "matches":
            versions[row["id"]] = row["engine_version"]
        elif table == "accepted_commands" and (
            row["match_id"] and row["status"] == "applied" and row["target_tick_number"]
        ):
            with_commands.add(row["match_id"])

    ranked = sorted(results.values(), key=rank)
    extremes = [row for row in ranked if max(int(row["home_goals"]), int(row["away_goals"])) >= 6]
    sample = {}

    def include(matches, count):
        for row in matches[:count]:
            sample[row["match_id"]] = row

    manually_managed = [row for row in extremes if row["match_id"] in with_commands]
    include([row for row in manually_managed if versions[row["match_id"]] == "regulation-v9"], 1)
    include([row for row in manually_managed if row["match_id"] not in sample], 5 - len(sample))
    for score in ([0, 6], [3, 6]):
        include(
            [
                row
                for row in ranked
                if sorted([int(row["home_goals"]), int(row["away_goals"])]) == score
            ],
            3,
        )
    include([row for row in extremes if row["match_id"] not in sample], 20 - len(sample))

    selected = set(sample)
    if population:
        selected |= {
            match_id
            for match_id in results
            if match_id in with_commands or versions[match_id] == "regulation-v9"
        }
    snapshots, checkpoints, commands = {}, defaultdict(dict), defaultdict(list)
    for table, row in rows(path):
        match_id = row["id"] if table == "matches" else row["match_id"]
        if match_id not in selected:
            continue
        if table == "matches":
            snapshots[match_id] = row
        elif table == "match_ticks":
            checkpoints[match_id][f"tick:{row['tick_number']}"] = row
        elif table == "match_stages":
            checkpoints[match_id][row["stage"]] = row
        elif (
            table == "accepted_commands"
            and row["status"] == "applied"
            and row["target_tick_number"]
        ):
            commands[match_id].append(row)

    archives = {}
    for match_id in sorted(selected):
        match = snapshots[match_id]
        state = restore_state(json.loads(match["starting_snapshot"]))
        if state.tick or state.applied_commands:
            raise ValueError(f"{match_id}: invalid starting state")
        windows = defaultdict(list)
        for row in sorted(
            commands[match_id],
            key=lambda c: (
                c["accepted_at"],
                c["telegram_update_id"] is None,
                int(c["telegram_update_id"] or 0),
                int(c["effect_number"]),
                c["id"],
            ),
        ):
            halftime = row["applied_tick_number"] is None
            window = (
                {"16": "second_half", "31": "extra_first", "36": "extra_second"}[
                    row["target_tick_number"]
                ]
                if halftime
                else f"tick:{row['applied_tick_number']}"
            )
            command = AcceptedCommand(
                id=UUID(row["id"]),
                club_id=UUID(row["club_id"]),
                kind=row["kind"],
                payload_version=int(row["payload_version"]),
                target_tick_number=int(row["target_tick_number"]),
                payload=json.loads(row["payload"]),
            )
            windows[window].append(domain_command(command, state, halftime=halftime))
        archives[match_id] = Archive(
            match,
            results[match_id],
            checkpoints[match_id],
            {window: tuple(items) for window, items in windows.items()},
        )
    return sample, archives


def step(state, commands) -> tuple[str, TickResult]:
    if state.phase == MatchPhase.HALF_TIME:
        return "second_half", start_second_half(state, commands.get("second_half", ()))
    if state.phase in BREAK_PHASES:
        stage = "extra_first" if state.phase == MatchPhase.EXTRA_BREAK else "extra_second"
        return stage, start_extra_half(state, commands.get(stage, ()))
    if state.phase == MatchPhase.PENALTIES:
        assert state.knockout and state.knockout.shootout
        kick = len(state.knockout.shootout.kicks) + 1
        return f"penalty:{kick}", advance_penalty(state, kick)
    tick = state.tick + 1
    stage = f"tick:{tick}"
    return stage, advance_tick(state, tick, commands.get(stage, ()))


def replay(initial: MatchState, archive: Archive, *, verify: bool):
    state = initial
    possessions, regulation, executed, events = [], None, {}, []
    while state.phase not in TERMINAL:
        stage, result = step(state, archive.commands)
        state = result.state
        if verify:
            row = archive.checkpoints[stage]
            if state_hash(state) != row["state_hash"]:
                raise ValueError(f"{initial.match_id}: archived hash differs at {stage}")
            if event_documents(result.events) != json.loads(row["events"]):
                raise ValueError(f"{initial.match_id}: archived events differ at {stage}")
        executed.update(dict.fromkeys(result.accepted_commands, "applied"))
        executed.update(result.rejected_commands)
        possessions.extend(result.home_possession_bps)
        events.extend(result.events)
        if stage == "tick:30":
            regulation = (state.home.stats.goals, state.away.stats.goals)
    if verify:
        if state_hash(state) != archive.result["state_hash"]:
            raise ValueError(f"{initial.match_id}: result hash differs")
        if any(
            command.id not in executed or executed[command.id] != "applied"
            for commands in archive.commands.values()
            for command in commands
        ):
            raise ValueError(f"{initial.match_id}: an archived command failed")
    return {
        "regulation_score": regulation,
        "minutes": state.game_minute,
        "home": asdict(state.home.stats),
        "away": asdict(state.away.stats),
        "home_possession_bps_by_minute": possessions,
        "events": dict(Counter(event.kind for event in events)),
        "commands": [
            {
                "window": window,
                "kind": str(command.kind),
                "side": str(command.side),
                "status": executed.get(command.id, "stage_not_reached"),
            }
            for window, commands in archive.commands.items()
            for command in commands
        ],
    }


def compare(archive, candidate_version):
    old = restore_state(json.loads(archive.match["starting_snapshot"]))
    before = replay(old, archive, verify=True)
    teams = (old.home, old.away)
    candidate = start_match(
        old.match_id,
        old.seed,
        *(team.snapshot for team in teams),
        engine_version=candidate_version,
        crowd=old.crowd,
        knockout=old.knockout,
        initial_energy={c.player_id: c.energy_bps for team in teams for c in team.conditions},
    )
    return {
        "id": str(old.match_id),
        "engine": old.engine_version,
        "clubs": [team.snapshot.name for team in teams],
        "date": archive.result["actual_start_at"],
        "competition": archive.result["competition"],
        "old": before,
        "new": replay(candidate, archive, verify=False),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("copy", type=Path)
    parser.add_argument("--candidate", default="regulation-v10")
    parser.add_argument(
        "--population", action="store_true", help="also run all V9 and managed games"
    )
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    sample, archives = load(args.copy, args.population)
    comparisons = {}
    for match_id, archive in archives.items():
        comparisons[match_id] = compare(archive, args.candidate)
    args.output.write_text(
        json.dumps(
            {
                "sample": list(sample),
                "comparisons": comparisons,
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
