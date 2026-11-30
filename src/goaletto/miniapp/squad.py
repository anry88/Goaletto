"""Roster and player card documents for the Mini App."""

import asyncio
from base64 import b64encode
from datetime import datetime
from functools import lru_cache
from io import BytesIO
from uuid import UUID

from PIL import Image
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application.club_view import get_player_card, get_squad_page
from goaletto.application.discipline import plan_scope
from goaletto.application.history import ReportLineupPlayer
from goaletto.domain.finances import MAX_MONEY
from goaletto.domain.market import MIN_PRICE
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import (
    AppearanceIdentity,
    Club,
    Fixture,
    FixturePlan,
    Person,
    PlayerDiscipline,
    SalaryContract,
    Season,
)
from goaletto.miniapp.auth import read_actor
from goaletto.portraits.whole import WholePortraitRecipe, recipe_for_age, render_whole
from goaletto.presentation.person_names import person_name

PLAYER_SKILLS = (
    "goalkeeping",
    "defending",
    "playmaking",
    "winger",
    "attacking",
    "set_pieces",
    "stamina",
    "pace",
    "leadership",
    "loyalty",
)


async def _suspensions(
    session: AsyncSession, club_id: UUID, person_ids: list[UUID]
) -> dict[UUID, list[dict[str, str | int]]]:
    bans = (
        await session.scalars(
            select(PlayerDiscipline)
            .where(PlayerDiscipline.person_id.in_(person_ids), PlayerDiscipline.bans > 0)
            .order_by(PlayerDiscipline.scope)
        )
    ).all()
    if not bans:
        return {}
    pending = await session.scalars(
        select(FixturePlan)
        .join(Season, Season.id == FixturePlan.season_id)
        .outerjoin(Fixture, Fixture.id == FixturePlan.id)
        .where(
            Season.status.in_(("scheduled", "active")),
            FixturePlan.competition != "friendly",
            or_(
                FixturePlan.home_club_id == club_id,
                FixturePlan.away_club_id == club_id,
                FixturePlan.possible_club_ids.contains([str(club_id)]),
            ),
            or_(Fixture.id.is_(None), Fixture.status.in_(("scheduled", "live", "paused"))),
        )
    )
    scopes = {await plan_scope(session, plan) for plan in pending}
    result: dict[UUID, list[dict[str, str | int]]] = {}
    for ban in bans:
        if ban.scope in scopes:
            result.setdefault(ban.person_id, []).append(
                {"competition": ban.scope.split(":", 1)[0], "matches": ban.bans}
            )
    return result


async def load_squad(database: Database, telegram_id: int, now: datetime) -> dict[str, object]:
    async with database.transaction() as session:
        roster = await get_squad_page(
            session, await read_actor(session, telegram_id, now), 1, record=False
        )
        ids = [member.person_id for member in roster.members]
        suspensions = await _suspensions(session, roster.club.id, ids)
        rows = await session.execute(
            select(
                Person.id,
                Person.appearance_identity_id,
                Person.appearance_variant_id,
                AppearanceIdentity.catalog_version,
            )
            .join(AppearanceIdentity, AppearanceIdentity.id == Person.appearance_identity_id)
            .where(Person.id.in_(ids))
        )
        recipes = {
            person_id: WholePortraitRecipe(version, identity, variant)
            for person_id, identity, variant, version in rows
        }

    def build_players() -> list[dict[str, object]]:
        return [
            {
                "id": str(member.person_id),
                "name": person_name(member),
                "position": member.position,
                "slot_position": member.slot_position,
                "slot": member.slot,
                "age": member.age,
                "form": member.form,
                "energy": member.energy_bps / 100,
                "status": member.status,
                "injured": member.injured,
                "suspensions": suspensions.get(member.person_id, []),
                "thumbnail_webp": _portrait(
                    recipes[member.person_id],
                    member.age,
                    roster.club.kit_primary,
                    roster.club.kit_secondary,
                    thumbnail=True,
                )
                if member.person_id in recipes
                else None,
            }
            for member in roster.members
        ]

    return {
        "club": roster.club.name,
        "formation": roster.formation,
        "players": await asyncio.to_thread(build_players),
    }


@lru_cache(maxsize=256)
def _portrait(
    recipe: WholePortraitRecipe,
    age: int,
    kit_primary: str,
    kit_secondary: str,
    *,
    thumbnail: bool = False,
    bank: str = "players",
) -> str | None:
    try:
        try:
            recipe = recipe_for_age(recipe, bank=bank, age=age)
        except ValueError:
            if bank != "staff":
                raise
        result = render_whole(recipe, kit_primary=kit_primary, kit_secondary=kit_secondary, size=96)
        buffer = BytesIO()
        if thumbnail:
            result.resize((64, 64), Image.Resampling.LANCZOS).save(
                buffer, format="WEBP", quality=78
            )
        else:
            result.save(buffer, format="PNG")
    except (OSError, ValueError):
        return None
    return b64encode(buffer.getvalue()).decode("ascii")


async def load_player(
    database: Database, telegram_id: int, person_id: UUID, now: datetime
) -> dict[str, object]:
    async with database.transaction() as session:
        card = await get_player_card(
            session, await read_actor(session, telegram_id, now), person_id, record=False
        )
        salary = None
        suspensions: list[dict[str, str | int]] = []
        if card.club_id is not None:
            suspensions = (await _suspensions(session, card.club_id, [person_id])).get(
                person_id, []
            )
            salary = await session.scalar(
                select(SalaryContract.weekly_rate)
                .where(
                    SalaryContract.person_id == person_id,
                    SalaryContract.club_id == card.club_id,
                    SalaryContract.role == "player",
                    SalaryContract.started_at <= now,
                    (SalaryContract.ended_at.is_(None)) | (SalaryContract.ended_at > now),
                )
                .order_by(SalaryContract.started_at.desc())
                .limit(1)
            )
    visible_positions = dict.fromkeys(
        (card.position, *card.alternative_positions, *card.played_positions)
    )
    experience = dict(card.position_experience)
    return {
        "name": person_name(card),
        "age": card.age,
        "positions": (card.position, *card.alternative_positions),
        "form": card.form if card.club_id is not None else None,
        "energy": card.energy_bps / 100 if card.club_id is not None else None,
        "status": card.status,
        "suspensions": suspensions,
        "sale_minimum": MIN_PRICE if card.status == "active" else None,
        "sale_maximum": str(MAX_MONEY) if card.status == "active" else None,
        "injury": card.injury_severity,
        "injured_until": (
            card.injured_until.isoformat() if card.injured and card.injured_until else None
        ),
        "salary": str(salary) if salary is not None else None,
        "skills": {key: getattr(card, key) for key in PLAYER_SKILLS},
        "experience": {key: experience.get(key, 0) / 10_000 for key in visible_positions},
        "portrait_png": await asyncio.to_thread(
            _portrait,
            WholePortraitRecipe(
                card.catalog_version, card.appearance_identity_id, card.appearance_variant_id
            ),
            card.age,
            card.kit_primary,
            card.kit_secondary,
        ),
    }


async def match_portrait(
    session: AsyncSession, club_id: UUID, player: ReportLineupPlayer
) -> str | None:
    person = await session.get(Person, player.person_id)
    club = await session.get(Club, club_id)
    if person is None or club is None:
        return None
    identity = await session.get(AppearanceIdentity, person.appearance_identity_id)
    if identity is None:
        return None
    return await asyncio.to_thread(
        _portrait,
        WholePortraitRecipe(identity.catalog_version, identity.id, person.appearance_variant_id),
        player.age,
        club.kit_primary,
        club.kit_secondary,
    )
