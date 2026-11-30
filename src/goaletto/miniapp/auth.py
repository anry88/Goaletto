"""Authenticate the signed Telegram launch before reading any game data."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import parse_qsl
from uuid import UUID, uuid4, uuid5

from aiogram.utils.web_app import WebAppUser, safe_parse_webapp_init_data
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application.game_actions import Actor, PermissionDenied
from goaletto.infrastructure.models import Manager

AUTH_MAX_AGE = timedelta(hours=1)
CLOCK_SKEW = timedelta(seconds=30)
LAUNCH_NAMESPACE = UUID("04f16198-8fee-4eee-8c61-64be4ad80685")


@dataclass(frozen=True)
class MiniAppLaunch:
    operation: UUID
    start_param: str | None


def verified_launch(authorization: str, telegram_id: int) -> MiniAppLaunch:
    """Read the stable launch key and attribution after signature verification."""
    fields = dict(parse_qsl(authorization.partition(" ")[2], max_num_fields=20))
    return MiniAppLaunch(
        uuid5(LAUNCH_NAMESPACE, f"{telegram_id}:{fields['hash']}"),
        fields.get("start_param"),
    )


def telegram_user(authorization: str, token: str, *, now: float) -> WebAppUser | None:
    scheme, _, data = authorization.partition(" ")
    if scheme.lower() != "telegram" or not data or len(data) > 4096:
        return None
    try:
        fields = parse_qsl(data, strict_parsing=True, max_num_fields=20)
        if len(fields) != len(dict(fields)):
            return None
        launch = safe_parse_webapp_init_data(token, data)
        age = now - launch.auth_date.timestamp()
    except (ValueError, TypeError, OverflowError, OSError):
        return None
    user = launch.user
    if (
        not -CLOCK_SKEW.total_seconds() <= age <= AUTH_MAX_AGE.total_seconds()
        or user is None
        or user.is_bot
        or not 0 < user.id < 2**63
    ):
        return None
    return user


async def read_actor(session: AsyncSession, telegram_id: int, now: datetime) -> Actor:
    manager = await session.scalar(select(Manager).where(Manager.telegram_id == telegram_id))
    if manager is None:
        raise PermissionDenied("Manager has no club")
    return Actor(manager.id, manager.telegram_id, None, uuid4(), now)
