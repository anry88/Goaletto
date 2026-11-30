"""Staff and private scouting documents for club management."""

import asyncio
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import candidates, scouting, staff_cards
from goaletto.application.game_actions import Actor, owned_club
from goaletto.domain.finances import PRIMARY, SCOUT_SEARCH_DAYS, scout_mission_fee
from goaletto.infrastructure.models import Manager, Person
from goaletto.miniapp.squad import PLAYER_SKILLS, _portrait
from goaletto.portraits.whole import WholePortraitRecipe
from goaletto.presentation.person_names import person_name


def _person(person: Person) -> dict[str, Any]:
    return {
        "id": person.id,
        "name": person.name,
        "display_name": person_name(person),
        "age": person.age,
        "country_code": person.country_code,
    }


async def load_staff_resource(
    session: AsyncSession, actor: Actor, resource: str, object_id: UUID | None
) -> dict[str, Any]:
    manager = await session.get(Manager, actor.manager_id)
    zone = manager.timezone_name if manager else "UTC"
    if resource == "staff-card":
        if object_id is None:
            raise ValueError("Missing staff ID")
        owner, _ = await owned_club(session, actor)
        card = await staff_cards.load_staff_card(session, actor, owner.id, object_id, record=False)
        person = card.person
        portrait = await asyncio.to_thread(
            _portrait,
            WholePortraitRecipe(
                card.catalog_version, person.appearance_identity_id, person.appearance_variant_id
            ),
            person.age,
            card.kit_primary,
            card.kit_secondary,
            bank="staff",
        )
        career = card.career
        return {
            "ownership_id": owner.id,
            "zone": zone,
            "person": _person(person),
            "portrait_png": portrait,
            "role": card.role,
            "terms": card.terms,
            "employed": card.employed,
            "replacing": card.replacing,
            "former_club": card.former_club,
            "former_position": card.former_position,
            "private_until": (
                career.expires_at
                if career and career.status == "pending" and not card.employed
                else None
            ),
        }

    if resource == "scout":
        screen = await scouting.load_scout(session, actor, record=False)
        signing_reason, signing_opens = None, None
        if screen.findings:
            _, club = await owned_club(session, actor)
            _, signing_reason, signing_opens = await scouting.signing_availability(
                session, club.id, actor.at
            )
        return {
            "signing_reason": signing_reason,
            "signing_opens": signing_opens,
            "ownership_id": screen.ownership_id,
            "zone": zone,
            "scout": _person(screen.scout) if screen.scout else None,
            "skill": screen.skill,
            "cycle_rate": screen.cycle_rate,
            "money": screen.money,
            "positions": tuple(PRIMARY),
            "search_fees": {
                str(days): str(scout_mission_fee(screen.skill, days))
                for days in SCOUT_SEARCH_DAYS
                if screen.scout is not None
            },
            "missions": [
                {
                    "id": mission.id,
                    "status": mission.status,
                    "position": mission.position,
                    "days": mission.days,
                    "fee": mission.fee,
                    "due_at": mission.due_at,
                    "finished_at": mission.finished_at,
                    "expires_at": mission.expires_at,
                }
                for mission in screen.missions
            ],
            "findings": [
                {
                    "person": _person(item.person),
                    "position": item.player.position,
                    "alternatives": item.player.alternative_positions,
                    "potential": [item.offer.potential_low, item.offer.potential_high],
                    "skills": {key: getattr(item.player, key) for key in PLAYER_SKILLS[:8]},
                    "terms": {
                        "mission_id": item.offer.mission_id,
                        "fee": item.offer.fee,
                        "cycle_rate": item.offer.cycle_rate,
                    },
                }
                for item in screen.findings
            ],
        }

    staff = (
        await candidates.load_club_staff(session, actor, record=False)
        if resource == "staff"
        else await candidates.load_candidates(session, actor, "staff", record=False)
    )
    return {
        "ownership_id": staff.ownership_id,
        "zone": zone,
        "club_name": staff.club_name,
        "available_money": staff.available_money,
        "employed": staff.employed,
        "employee_ids": staff.employee_ids,
        "items": [
            {
                "person": _person(item.person),
                "offer": {
                    "kind": item.offer.kind,
                    "profile": item.offer.profile,
                    "fee": item.offer.fee,
                    "weekly_rate": item.offer.weekly_rate,
                },
                "skills": item.skills,
                "wage": item.wage,
                "loyal": item.loyal,
                "private_until": item.private_until,
            }
            for item in staff.items
        ],
    }
