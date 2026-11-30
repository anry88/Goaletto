"""Roster and player card documents for the Mini App."""

import asyncio
from base64 import b64encode
from datetime import datetime
from functools import lru_cache
from io import BytesIO
from uuid import UUID

from PIL import Image
from sqlalchemy import select

from goaletto.application.club_view import get_player_card, get_squad_page
from goaletto.application.game_actions import PermissionDenied
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import AppearanceIdentity, Person, SalaryContract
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


async def load_squad(database: Database, telegram_id: int, now: datetime) -> dict[str, object]:
    async with database.transaction() as session:
        roster = await get_squad_page(
            session, await read_actor(session, telegram_id, now), 1, record=False
        )
        rows = await session.execute(
            select(
                Person.id,
                Person.appearance_identity_id,
                Person.appearance_variant_id,
                AppearanceIdentity.catalog_version,
            )
            .join(AppearanceIdentity, AppearanceIdentity.id == Person.appearance_identity_id)
            .where(Person.id.in_([member.person_id for member in roster.members]))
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
) -> str | None:
    try:
        recipe = recipe_for_age(recipe, bank="players", age=age)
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
        if card.club_id is None:
            raise PermissionDenied("Player is outside the current squad")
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
        "form": card.form,
        "energy": card.energy_bps / 100,
        "status": card.status,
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
