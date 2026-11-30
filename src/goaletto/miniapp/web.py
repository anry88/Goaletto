"""Same-origin, read-only Goaletto Mini App preview."""

import asyncio
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, TypedDict
from uuid import uuid4

from aiohttp import web
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from goaletto.application.club_view import get_owned_club
from goaletto.application.game_actions import Actor, PermissionDenied
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import Manager
from goaletto.miniapp.auth import telegram_user

STATIC = Path(__file__).with_name("static")
logger = logging.getLogger(__name__)
RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self' https://telegram.org; "
        "style-src 'self'; connect-src 'self' https://web.telegram.org; "
        "base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org"
    ),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}


class ClubSummary(TypedDict):
    name: str
    tier: int
    budget: str
    supporters: int
    stadium_capacity: int
    vip: bool


class Home(TypedDict):
    locale: Literal["ru", "en"]
    club: ClubSummary | None


async def load_home(database: Database, telegram_id: int, *, now: datetime) -> Home:
    async with database.transaction() as session:
        manager = await session.scalar(select(Manager).where(Manager.telegram_id == telegram_id))
        home: Home = {"locale": "ru", "club": None}
        if manager is None:
            return home
        home["locale"] = "en" if manager.locale == "en" else "ru"
        actor = Actor(manager.id, manager.telegram_id, None, uuid4(), now)
        try:
            card = await get_owned_club(session, actor, record=False)
        except PermissionDenied:
            return home
        home["club"] = {
            "name": card.name,
            "tier": card.tier,
            "budget": str(card.budget),
            "supporters": card.supporters,
            "stadium_capacity": card.stadium_capacity,
            "vip": card.vip,
        }
        return home


def create_app(database: Database, *, token: str, allowed_ids: frozenset[int]) -> web.Application:
    if not token or not allowed_ids:
        raise ValueError("Mini App requires a test bot token and a nonempty tester allowlist")

    async def home(request: web.Request) -> web.Response:
        headers = request.headers.getall("Authorization", [])
        now = datetime.now(UTC)
        user = telegram_user(headers[0], token, now=now.timestamp()) if len(headers) == 1 else None
        if user is None:
            return web.json_response(
                {"error": "invalid_launch"}, status=401, headers=RESPONSE_HEADERS
            )
        if user.id not in allowed_ids:
            return web.json_response(
                {"error": "access_denied"}, status=403, headers=RESPONSE_HEADERS
            )
        try:
            async with asyncio.timeout(5):
                result = await load_home(database, user.id, now=now)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App club unavailable (%s)", type(exc).__name__)
            return web.json_response({"error": "unavailable"}, status=503, headers=RESPONSE_HEADERS)
        return web.json_response(result, headers=RESPONSE_HEADERS)

    async def assets(request: web.Request) -> web.Response:
        path = request.path
        filename, content_type = {
            "/": ("index.html", "text/html"),
            "/app.js": ("app.js", "text/javascript"),
            "/app.css": ("app.css", "text/css"),
        }[path]
        return web.Response(
            body=(STATIC / filename).read_bytes(),
            content_type=content_type,
            charset="utf-8",
            headers=RESPONSE_HEADERS,
        )

    app = web.Application(client_max_size=128 * 1024)
    app.router.add_get("/", assets)
    app.router.add_get("/app.js", assets)
    app.router.add_get("/app.css", assets)
    app.router.add_get("/api/v1/home", home, allow_head=False)
    return app
