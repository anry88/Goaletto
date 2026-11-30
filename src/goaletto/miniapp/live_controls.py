"""The manager's frozen and projected command options for a single live match."""

from dataclasses import asdict
from typing import Any
from uuid import UUID

from goaletto.application.live_commands import LiveScreen
from goaletto.domain.match_commands import replacement_candidates
from goaletto.domain.match_types import (
    INJURY_COVER_ENGINE_VERSION,
    Instruction,
    Mentality,
    Side,
    Tactic,
)


def controls_document(screen: LiveScreen) -> dict[str, Any]:
    state, projected = screen.state, screen.projected
    result = {
        "ownership_id": screen.ownership_id,
        "fixture_id": screen.fixture_id,
        "match_id": screen.match_id,
        "club_id": screen.club_id,
        "club_name": screen.club_name,
        "side": screen.side,
        "next_lineup_lock_at": screen.next_lineup_lock_at,
        "next_is_home": screen.next_is_home,
        "next_locked": screen.next_locked,
        "target": screen.target,
        "halftime": screen.halftime,
        "deadline": screen.deadline,
        "open": screen.open,
        "timezone_name": screen.timezone_name,
        "recent": [asdict(receipt) for receipt in screen.recent],
    }
    if state is None or projected is None:
        return result

    own_home = screen.side == Side.HOME
    current = state.home if own_home else state.away
    team = projected.home if own_home else projected.away
    coach = team.snapshot.coach.abilities if team.snapshot.coach else None
    policy = state.policy
    tactic_limit = coach.tactic_changes if coach else policy.max_tactic_changes
    instruction_limit = coach.instruction_changes if coach else policy.max_instruction_changes
    counts = {
        "substitution": (current.substitutions, team.substitutions, policy.max_substitutions),
        "windows": (
            len(current.substitution_windows),
            len(team.substitution_windows),
            policy.max_windows,
        ),
        "tactics": (current.tactic_changes, team.tactic_changes, tactic_limit),
        "instruction": (current.instruction_changes, team.instruction_changes, instruction_limit),
        "mentality": (
            current.mentality_changes,
            team.mentality_changes,
            coach.mentality_changes if coach else None,
        ),
    }
    can_substitute = (
        screen.open
        and team.substitutions < policy.max_substitutions
        and (
            screen.halftime
            or screen.target in team.substitution_windows
            or len(team.substitution_windows) < policy.max_windows
        )
    )
    people = {p.id: p for p in team.snapshot.players}
    conditions = {c.player_id: c for c in team.conditions}

    def card(person_id: UUID, position: str | None = None) -> dict[str, Any]:
        player, condition = people[person_id], conditions[person_id]
        return {
            "id": person_id,
            "name": player.name,
            "position": position or player.position,
            "form": player.form,
            "energy": condition.energy_bps // 100,
            "injured": condition.injured,
            "dismissed": condition.dismissed,
        }

    substitutes = []
    if can_substitute:
        for slot in (*team.injury_vacancies, *team.lineup):
            if conditions[slot.player_id].dismissed:
                continue
            bench = (
                replacement_candidates(team, slot.position)
                if state.engine_version == INJURY_COVER_ENGINE_VERSION
                else tuple(
                    p
                    for p in team.bench
                    if not conditions[p].injured and not conditions[p].dismissed
                )
            )
            if bench:
                substitutes.append(
                    {
                        "outgoing": card(slot.player_id, slot.position),
                        "incoming": [card(p) for p in bench],
                    }
                )
    active_instructions = {item.player_id: item.instruction for item in team.instructions}
    options = {
        "substitution": substitutes,
        "tactics": [
            tactic
            for tactic in Tactic
            if tactic != team.tactic and (coach is None or tactic in coach.tactics)
        ]
        if screen.open and team.tactic_changes < tactic_limit
        else [],
        "mentality": [item for item in Mentality if item != team.mentality]
        if screen.open and (coach is None or team.mentality_changes < coach.mentality_changes)
        else [],
        "instruction": [
            {
                "player": card(slot.player_id, slot.position),
                "options": [
                    item for item in Instruction if item != active_instructions.get(slot.player_id)
                ],
            }
            for slot in team.lineup
            if slot.position != "GK"
        ]
        if screen.open
        and state.engine_version != "regulation-v1"
        and team.instruction_changes < instruction_limit
        else [],
    }
    return {
        **result,
        "limits": counts,
        "options": options,
        "current": {"tactic": current.tactic, "mentality": current.mentality},
        "projected": {"tactic": team.tactic, "mentality": team.mentality},
        "players": [
            {"id": p.id, "name": p.name, "position": p.position} for p in current.snapshot.players
        ],
    }
