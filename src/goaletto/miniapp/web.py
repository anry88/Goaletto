"""Same-origin Goaletto Mini App preview."""

import asyncio
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, TypedDict
from uuid import UUID, uuid4

from aiogram.utils.web_app import WebAppUser
from aiohttp import web
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from goaletto.application.club_view import ClubCard, get_owned_club
from goaletto.application.game_actions import Actor, PermissionDenied
from goaletto.application.onboarding import ClubUnavailable
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import Manager
from goaletto.miniapp.auth import telegram_user
from goaletto.miniapp.calendar import load_calendar, load_next_match
from goaletto.miniapp.entry import list_offers, select_club
from goaletto.miniapp.squad import load_player, load_squad

STATIC = Path(__file__).with_name("static")
logger = logging.getLogger(__name__)
RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self' https://telegram.org; "
        "style-src 'self'; img-src data:; connect-src 'self' https://web.telegram.org; "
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
        home["club"] = club_summary(card)
        return home


def club_summary(card: ClubCard) -> ClubSummary:
    return {
        "name": card.name,
        "tier": card.tier,
        "budget": str(card.budget),
        "supporters": card.supporters,
        "stadium_capacity": card.stadium_capacity,
        "vip": card.vip,
    }


def create_app(database: Database, *, token: str, allowed_ids: frozenset[int]) -> web.Application:
    if not token or not allowed_ids:
        raise ValueError("Mini App requires a test bot token and a nonempty tester allowlist")

    def authenticate(request: web.Request, now: datetime) -> WebAppUser | web.Response:
        headers = request.headers.getall("Authorization", [])
        user = telegram_user(headers[0], token, now=now.timestamp()) if len(headers) == 1 else None
        if user is None:
            return error("invalid_launch", 401)
        if user.id not in allowed_ids:
            return error("access_denied", 403)
        return user

    def error(code: str, status: int) -> web.Response:
        return web.json_response({"error": code}, status=status, headers=RESPONSE_HEADERS)

    async def home(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            async with asyncio.timeout(5):
                result = await load_home(database, user.id, now=now)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App club unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(result, headers=RESPONSE_HEADERS)

    async def club_offers(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        raw_page = request.query.get("page", "1")
        if len(raw_page) > 5 or not raw_page.isascii() or not raw_page.isdecimal():
            return error("invalid_page", 400)
        page = int(raw_page)
        if not 1 <= page <= 10000:
            return error("invalid_page", 400)
        try:
            async with asyncio.timeout(5):
                items, has_next, blocked = await list_offers(database, user.id, page, now)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App offers unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(
            {
                "offers": [
                    {"id": str(item.id), "name": item.name, "budget": str(item.budget)}
                    for item in items
                ],
                "has_next": has_next,
                "blocked_until": blocked.isoformat() if blocked is not None else None,
            },
            headers=RESPONSE_HEADERS,
        )

    async def club_claim(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            payload = await request.json()
            if not isinstance(payload, dict):
                return error("invalid_claim", 400)
            club_id = UUID(payload["club_id"])
            operation = UUID(payload["operation_id"])
        except (AttributeError, KeyError, TypeError, ValueError):
            return error("invalid_claim", 400)
        try:
            async with asyncio.timeout(15):
                card, locale = await select_club(
                    database,
                    telegram_id=user.id,
                    locale="en" if (user.language_code or "").startswith("en") else "ru",
                    club_id=club_id,
                    operation=operation,
                    now=now,
                )
        except (ClubUnavailable, PermissionDenied):
            return error("club_unavailable", 409)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App claim unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(
            {"club": club_summary(card), "locale": "en" if locale == "en" else "ru"},
            headers=RESPONSE_HEADERS,
        )

    async def roster(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            async with asyncio.timeout(8):
                if "person_id" in request.match_info:
                    person_id = UUID(request.match_info["person_id"])
                    data = await load_player(database, user.id, person_id, now)
                else:
                    data = await load_squad(database, user.id, now)
        except (PermissionDenied, ValueError):
            return error("roster_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App roster unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(data, headers=RESPONSE_HEADERS)

    async def calendar(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        raw_page = request.query.get("page", "1")
        if raw_page not in {"1", "2", "3"}:
            return error("invalid_page", 400)
        try:
            async with asyncio.timeout(5):
                data = await load_calendar(database, user.id, now, int(raw_page))
        except (PermissionDenied, ValueError):
            return error("calendar_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App calendar unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(data, headers=RESPONSE_HEADERS)

    async def next_match(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            async with asyncio.timeout(5):
                data = await load_next_match(database, user.id, now)
        except (PermissionDenied, ValueError):
            return error("match_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App next match unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(data, headers=RESPONSE_HEADERS)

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
    app.router.add_get("/api/v1/clubs", club_offers, allow_head=False)
    app.router.add_get("/api/v1/calendar", calendar, allow_head=False)
    app.router.add_get("/api/v1/match/next", next_match, allow_head=False)
    app.router.add_get("/api/v1/squad", roster, allow_head=False)
    app.router.add_get("/api/v1/squad/{person_id}", roster, allow_head=False)
    app.router.add_post("/api/v1/clubs/claim", club_claim)
    return app
