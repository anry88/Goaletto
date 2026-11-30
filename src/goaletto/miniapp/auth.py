"""Authenticate the signed Telegram launch before reading any game data."""

from datetime import timedelta
from urllib.parse import parse_qsl

from aiogram.utils.web_app import WebAppUser, safe_parse_webapp_init_data

AUTH_MAX_AGE = timedelta(hours=1)
CLOCK_SKEW = timedelta(seconds=30)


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
