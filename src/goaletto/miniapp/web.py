"""Same-origin Goaletto Mini App."""

import asyncio
import logging
from base64 import b64encode
from collections import deque
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from time import monotonic
from typing import Literal, TypedDict
from uuid import UUID, uuid4

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError
from aiogram.utils.web_app import WebAppUser
from aiohttp import web
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from goaletto.application.club_view import ClubCard, get_owned_club
from goaletto.application.game_actions import Actor, PermissionDenied, owned_club
from goaletto.application.lineup import LineupLocked, LineupStale
from goaletto.application.live_commands import CommandUnavailable
from goaletto.application.onboarding import ClubUnavailable
from goaletto.domain.club_names import InvalidClubName
from goaletto.domain.lineup import LineupInvalid
from goaletto.domain.nationalities import flag
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import MINIAPP_SCREENS, Manager
from goaletto.miniapp.auth import read_actor, telegram_user, verified_launch
from goaletto.miniapp.calendar import load_active_match, load_calendar, load_next_match
from goaletto.miniapp.commands import (
    COMMANDS,
    CommandConflict,
    CommandRequest,
    StaleOwnership,
    execute_command,
)
from goaletto.miniapp.entry import accept_app_entry, list_offers, prepare_entry, select_club
from goaletto.miniapp.live import load_live
from goaletto.miniapp.navigation import record_navigation
from goaletto.miniapp.payments import invoice_for_order
from goaletto.miniapp.reads import load_form
from goaletto.miniapp.squad import load_player, load_squad
from goaletto.portraits.club_kit import render_club_kit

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
    flag: str
    kit_png: str | None
    ownership_id: str | None


class Home(TypedDict):
    locale: Literal["ru", "en"]
    club: ClubSummary | None
    live_match: dict[str, object] | None


async def load_home(database: Database, telegram_id: int, *, now: datetime) -> Home:
    async with database.transaction() as session:
        manager = await session.scalar(select(Manager).where(Manager.telegram_id == telegram_id))
        home: Home = {"locale": "ru", "club": None, "live_match": None}
        if manager is None:
            return home
        home["locale"] = "en" if manager.locale == "en" else "ru"
        actor = Actor(manager.id, manager.telegram_id, None, uuid4(), now)
        try:
            card = await get_owned_club(session, actor, record=False)
        except PermissionDenied:
            return home
        home["club"] = club_summary(card)
        home["live_match"] = await load_active_match(
            session, card.id, manager.timezone_name or "UTC"
        )
        return home


@lru_cache(maxsize=128)
def _kit_png(primary: str, secondary: str) -> str | None:
    try:
        return b64encode(render_club_kit(primary, secondary)).decode("ascii")
    except ValueError:
        return None


def club_summary(card: ClubCard) -> ClubSummary:
    return {
        "name": card.name,
        "tier": card.tier,
        "budget": str(card.budget),
        "supporters": card.supporters,
        "stadium_capacity": card.stadium_capacity,
        "vip": card.vip,
        "flag": flag(card.country_code) if card.country_code else "",
        "kit_png": _kit_png(card.kit_primary, card.kit_secondary),
        "ownership_id": str(card.ownership_id) if card.ownership_id else None,
    }


def create_app(
    database: Database,
    *,
    token: str,
    allowed_ids: frozenset[int] | None,
    public_origin: str | None = None,
    invoice_bot: Bot | None = None,
    payment_support_enabled: bool = False,
    entry_internal_ids: frozenset[int] | None = None,
) -> web.Application:
    if not token or allowed_ids == frozenset():
        raise ValueError("Mini App requires a bot token and an explicit access policy")

    rate_windows: dict[tuple[int, str], deque[float]] = {}

    def authenticate(
        request: web.Request, now: datetime, *, navigation: bool = False
    ) -> WebAppUser | web.Response:
        headers = request.headers.getall("Authorization", [])
        user = telegram_user(headers[0], token, now=now.timestamp()) if len(headers) == 1 else None
        if user is None:
            return error("invalid_launch", 401)
        if allowed_ids is not None and user.id not in allowed_ids:
            return error("access_denied", 403)
        method = "navigation" if navigation else "write" if request.method == "POST" else "read"
        limit = {"navigation": 60, "write": 20, "read": 120}[method]
        burst = rate_windows.setdefault((user.id, method), deque())
        observed = monotonic()
        while burst and burst[0] <= observed - 60:
            burst.popleft()
        if len(burst) >= limit:
            return web.json_response(
                {"error": "rate_limited"},
                status=429,
                headers={**RESPONSE_HEADERS, "Retry-After": "60"},
            )
        burst.append(observed)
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

    def identity_locale(user: WebAppUser) -> str:
        return "en" if (user.language_code or "").startswith("en") else "ru"

    async def open_entry(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        if entry_internal_ids is not None:
            launch = verified_launch(request.headers["Authorization"], user.id)
            try:
                async with asyncio.timeout(5), database.transaction() as session:
                    await accept_app_entry(
                        session,
                        telegram_id=user.id,
                        locale=identity_locale(user),
                        internal=user.id in entry_internal_ids,
                        launch=launch,
                        now=now,
                    )
            except (OSError, SQLAlchemyError, TimeoutError):
                logger.warning("Mini App opening could not be recorded")
                return error("unavailable", 503)
        return web.Response(status=204, headers=RESPONSE_HEADERS)

    async def club_prepare(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            async with asyncio.timeout(5):
                state = await prepare_entry(database, user.id, now)
        except (OSError, SQLAlchemyError, TimeoutError):
            return error("unavailable", 503)
        return web.json_response({"status": state}, headers=RESPONSE_HEADERS)

    async def navigation_click(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now, navigation=True)
        if isinstance(user, web.Response):
            return user
        try:
            payload = await request.json()
            if not isinstance(payload, dict) or set(payload) != {"operation_id", "screen"}:
                return error("invalid_navigation", 400)
            screen = payload["screen"]
            if not isinstance(screen, str) or screen not in MINIAPP_SCREENS:
                return error("invalid_navigation", 400)
            operation = UUID(payload["operation_id"])
        except (AttributeError, TypeError, ValueError):
            return error("invalid_navigation", 400)
        try:
            async with asyncio.timeout(3):
                await record_navigation(database, user.id, operation, screen, now)
        except (OSError, SQLAlchemyError, TimeoutError):
            logger.warning("Mini App navigation could not be recorded")
            return error("unavailable", 503)
        return web.Response(status=204, headers=RESPONSE_HEADERS)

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
                    locale=identity_locale(user),
                    club_id=club_id,
                    operation=operation,
                    now=now,
                    launch=(
                        verified_launch(request.headers["Authorization"], user.id)
                        if entry_internal_ids is not None
                        else None
                    ),
                    internal=entry_internal_ids is not None and user.id in entry_internal_ids,
                )
        except (ClubUnavailable, PermissionDenied):
            return error("club_unavailable", 409)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App claim unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(
            {
                "club": club_summary(card),
                "locale": "en" if locale == "en" else "ru",
                "live_match": None,
            },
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

    async def live(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        cursor = request.query.get("after", "0")
        if len(cursor) > 6 or not cursor.isascii() or not cursor.isdecimal():
            return error("invalid_cursor", 400)
        try:
            fixture_id = UUID(request.match_info["fixture_id"])
        except ValueError:
            return error("invalid_fixture", 400)
        try:
            async with asyncio.timeout(5):
                result = await load_live(database, user.id, fixture_id, now, int(cursor))
        except PermissionDenied:
            return error("match_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError, ValueError) as exc:
            logger.warning("Mini App live feed unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(result, headers=RESPONSE_HEADERS)

    @web.middleware
    async def api_origin(
        request: web.Request, handler: Callable[[web.Request], Awaitable[web.StreamResponse]]
    ) -> web.StreamResponse:
        if request.path.startswith("/api/v1/") and request.method == "POST":
            supplied = request.headers.getall("Origin", [])
            expected = public_origin or f"{request.scheme}://{request.host}"
            if supplied and supplied != [expected]:
                return error("origin_denied", 403)
        return await handler(request)

    async def contract(request: web.Request) -> web.Response:
        user = authenticate(request, datetime.now(UTC))
        if isinstance(user, web.Response):
            return user
        return web.json_response(
            {
                "api_version": 1,
                "command": CommandRequest.model_json_schema(),
                "commands": {
                    name: {
                        "scope": "account" if spec.account else "ownership",
                        "params": spec.model.model_json_schema(),
                    }
                    for name, spec in COMMANDS.items()
                },
            },
            headers=RESPONSE_HEADERS,
        )

    async def ownership(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            async with asyncio.timeout(5), database.transaction() as session:
                actor = await read_actor(session, user.id, now)
                owned, club = await owned_club(session, actor)
        except PermissionDenied:
            return error("ownership_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError):
            return error("unavailable", 503)
        return web.json_response(
            {"api_version": 1, "ownership_id": str(owned.id), "club_id": str(club.id)},
            headers=RESPONSE_HEADERS,
        )

    async def command(request: web.Request) -> web.Response:
        user = authenticate(request, datetime.now(UTC))
        if isinstance(user, web.Response):
            return user
        if request.content_type != "application/json":
            return error("invalid_command", 415)
        raw = await request.read()
        if len(raw) > 16_384:
            return error("command_too_large", 413)
        try:
            intent = CommandRequest.model_validate_json(raw)
        except (TypeError, ValueError):
            return error("invalid_command", 400)
        if intent.kind not in COMMANDS:
            return error("unknown_command", 400)
        if intent.kind == "stars.order" and invoice_bot is None:
            return error("payments_disabled", 409)
        if intent.kind == "stars.support" and not payment_support_enabled:
            return error("support_disabled", 409)
        try:
            async with asyncio.timeout(15):
                result = await execute_command(database, user.id, intent)
                if intent.kind == "stars.order" and invoice_bot is not None:
                    result = await invoice_for_order(
                        database, invoice_bot, user.id, UUID(result["id"])
                    )
        except ValidationError:
            return error("invalid_command", 400)
        except StaleOwnership:
            return error("stale_ownership", 409)
        except CommandConflict:
            return error("operation_conflict", 409)
        except LineupStale:
            return error("stale_version", 409)
        except (LineupLocked, CommandUnavailable):
            return error("deadline_or_window", 409)
        except InvalidClubName as exc:
            return web.json_response(
                {"error": "invalid_club_name", "reason": str(exc)},
                status=409,
                headers=RESPONSE_HEADERS,
            )
        except LineupInvalid as exc:
            return web.json_response(
                {"error": "command_unavailable", "reason": exc.code},
                status=409,
                headers=RESPONSE_HEADERS,
            )
        except (PermissionDenied, PermissionError):
            return error("command_denied", 403)
        except ValueError:
            return error("command_unavailable", 409)
        except (OSError, SQLAlchemyError, TelegramAPIError, TimeoutError) as exc:
            logger.warning("Mini App command unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        return web.json_response(
            {"operation_id": str(intent.operation_id), "kind": intent.kind, "result": result},
            headers=RESPONSE_HEADERS,
        )

    async def form(request: web.Request) -> web.Response:
        now = datetime.now(UTC)
        user = authenticate(request, now)
        if isinstance(user, web.Response):
            return user
        try:
            raw_page = request.query.get("page", "0")
            if len(raw_page) > 4 or not raw_page.isascii() or not raw_page.isdecimal():
                return error("invalid_query", 400)
            day_arg = request.query.get("day")
            day = date.fromisoformat(day_arg) if day_arg else None
            object_arg = request.query.get("id")
            object_id = UUID(object_arg) if object_arg else None
        except ValueError:
            return error("invalid_query", 400)
        try:
            async with asyncio.timeout(8):
                result = await load_form(
                    database,
                    user.id,
                    now,
                    request.match_info["resource"],
                    page=int(raw_page),
                    day=day,
                    query=request.query.get("q", ""),
                    position=request.query.get("position") or None,
                    object_id=object_id,
                )
        except (LookupError, PermissionDenied, ValueError):
            return error("resource_unavailable", 404)
        except (OSError, SQLAlchemyError, TimeoutError) as exc:
            logger.warning("Mini App form unavailable (%s)", type(exc).__name__)
            return error("unavailable", 503)
        if request.match_info["resource"] == "stars":
            result["checkout_enabled"] = invoice_bot is not None
            result["support_enabled"] = payment_support_enabled
        return web.json_response(result, headers=RESPONSE_HEADERS)

    async def assets(request: web.Request) -> web.Response:
        path = request.path
        filename, content_type = {
            "/": ("index.html", "text/html"),
            "/app.js": ("app.js", "text/javascript"),
            "/sections.js": ("sections.js", "text/javascript"),
            "/development.js": ("development.js", "text/javascript"),
            "/pickers.js": ("pickers.js", "text/javascript"),
            "/lineup.js": ("lineup.js", "text/javascript"),
            "/training.js": ("training.js", "text/javascript"),
            "/finance.js": ("finance.js", "text/javascript"),
            "/facilities.js": ("facilities.js", "text/javascript"),
            "/management.js": ("management.js", "text/javascript"),
            "/tournaments.js": ("tournaments.js", "text/javascript"),
            "/live-motion.js": ("live-motion.js", "text/javascript"),
            "/live.js": ("live.js", "text/javascript"),
            "/live-controls.js": ("live-controls.js", "text/javascript"),
            "/live-pitch.js": ("live-pitch.js", "text/javascript"),
            "/settings.js": ("settings.js", "text/javascript"),
            "/staff.js": ("staff.js", "text/javascript"),
            "/market.js": ("market.js", "text/javascript"),
            "/app.css": ("app.css", "text/css"),
        }[path]
        return web.Response(
            body=(STATIC / filename).read_bytes(),
            content_type=content_type,
            charset="utf-8",
            headers=RESPONSE_HEADERS,
        )

    app = web.Application(client_max_size=128 * 1024, middlewares=[api_origin])
    app.router.add_get("/", assets)
    app.router.add_get("/app.js", assets)
    app.router.add_get("/sections.js", assets)
    app.router.add_get("/development.js", assets)
    app.router.add_get("/pickers.js", assets)
    app.router.add_get("/lineup.js", assets)
    app.router.add_get("/training.js", assets)
    app.router.add_get("/finance.js", assets)
    app.router.add_get("/facilities.js", assets)
    app.router.add_get("/market.js", assets)
    app.router.add_get("/management.js", assets)
    app.router.add_get("/staff.js", assets)
    app.router.add_get("/tournaments.js", assets)
    app.router.add_get("/settings.js", assets)
    app.router.add_get("/live.js", assets)
    app.router.add_get("/live-motion.js", assets)
    app.router.add_get("/live-pitch.js", assets)
    app.router.add_get("/live-controls.js", assets)
    app.router.add_get("/app.css", assets)
    app.router.add_get("/api/v1/home", home, allow_head=False)
    app.router.add_post("/api/v1/entry/open", open_entry)
    app.router.add_post("/api/v1/navigation", navigation_click)
    app.router.add_get("/api/v1/clubs", club_offers, allow_head=False)
    app.router.add_get("/api/v1/calendar", calendar, allow_head=False)
    app.router.add_get("/api/v1/match/next", next_match, allow_head=False)
    app.router.add_get("/api/v1/match/{fixture_id}/live", live, allow_head=False)
    app.router.add_get("/api/v1/squad", roster, allow_head=False)
    app.router.add_get("/api/v1/squad/{person_id}", roster, allow_head=False)
    app.router.add_get("/api/v1/contract", contract, allow_head=False)
    app.router.add_get("/api/v1/ownership", ownership, allow_head=False)
    app.router.add_post("/api/v1/commands", command)
    app.router.add_get("/api/v1/game/{resource}", form, allow_head=False)
    app.router.add_post("/api/v1/clubs/claim", club_claim)
    app.router.add_post("/api/v1/clubs/prepare", club_prepare)
    return app
