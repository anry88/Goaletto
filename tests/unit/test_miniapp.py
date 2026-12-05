"""Exercise Telegram launch authentication and the Mini App HTTP contract."""

import hashlib
import hmac
import json
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode
from uuid import uuid4

import pytest
from aiohttp.test_utils import TestClient, TestServer

from goaletto.miniapp import web
from goaletto.miniapp.auth import telegram_user
from tests.unit.test_club_view_queries import Recorder

TOKEN = "123456:TEST_ONLY"
NOW = datetime(2026, 11, 30, 6, tzinfo=UTC)
TESTER = 123


def signed_launch(
    *,
    signed_at: datetime = NOW,
    user_id: int = TESTER,
    token: str = TOKEN,
) -> str:
    fields = {
        "auth_date": str(int(signed_at.timestamp())),
        "query_id": "miniapp-test-1",
        "signature": "test-supplied-signature-field",
        "user": json.dumps({"id": user_id, "first_name": "Test", "language_code": "en"}),
    }
    key = hmac.digest(b"WebAppData", token.encode(), hashlib.sha256)
    message = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    fields["hash"] = hmac.digest(key, message.encode(), hashlib.sha256).hex()
    return "Telegram " + urlencode(fields)


@pytest.mark.parametrize("offset", [-3601, 31])
def test_launch_rejects_expired_and_future_credentials(offset):
    launch = signed_launch(signed_at=NOW + timedelta(seconds=offset))
    assert telegram_user(launch, TOKEN, now=NOW.timestamp()) is None


@pytest.mark.parametrize("offset", [-3600, 0, 30])
def test_launch_accepts_signed_user_at_time_boundaries(offset):
    launch = signed_launch(signed_at=NOW + timedelta(seconds=offset))
    assert telegram_user(launch, TOKEN, now=NOW.timestamp()).id == TESTER


def test_launch_rejects_tampering_wrong_bot_and_duplicate_fields():
    launch = signed_launch()
    for data in [
        launch.replace("Test", "EntirelyDifferent"),
        signed_launch(token="234567:OTHER_BOT"),
        launch + "&auth_date=1",
        "Telegram hash=é",
    ]:
        assert telegram_user(data, TOKEN, now=NOW.timestamp()) is None


class ClubDatabase:
    def __init__(self, row):
        self.row = row
        self.opens = 0

    @asynccontextmanager
    async def transaction(self):
        self.opens += 1
        yield self.row


def club_database(now):
    class MiniAppRecorder(Recorder):
        async def scalar(self, statement):
            if statement.column_descriptions[0]["entity"] is Manager:
                return self.manager
            if statement.column_descriptions[0]["entity"] is StarOrder:
                return None
            return await super().scalar(statement)

    from goaletto.infrastructure.models import Manager, StarOrder

    row = MiniAppRecorder()
    row.manager.locale = "en"
    row.club.budget = 9_007_199_254_740_999
    row.ownership.expires_at = now + timedelta(days=1)
    return ClubDatabase(row)


async def test_home_reads_current_club_without_an_action_receipt():
    database = club_database(NOW)
    row = database.row
    last_action = row.ownership.last_game_action_at
    expires = row.ownership.expires_at
    result = await web.load_home(database, TESTER, now=NOW)
    assert result["club"] is not None
    assert result["club"]["kit_png"].startswith("iVBOR")
    del result["club"]["kit_png"]
    assert result == {
        "locale": "en",
        "club": {
            "name": "<Аврора>",
            "tier": 5,
            "budget": "9007199254740999",
            "supporters": 2500,
            "stadium_capacity": 5000,
            "vip": False,
            "flag": "",
            "ownership_id": str(row.ownership.id),
        },
        "live_match": None,
    }
    assert not row.added and not row.receipts
    assert row.ownership.last_game_action_at == last_action
    assert row.ownership.expires_at == expires
    assert await web.load_home(database, TESTER, now=expires) == {
        "locale": "en",
        "club": None,
        "live_match": None,
    }
    row.club.owner_telegram_id = TESTER + 1
    assert await web.load_home(database, TESTER, now=NOW) == {
        "locale": "en",
        "club": None,
        "live_match": None,
    }


@pytest.mark.parametrize("status", ["live", "paused"])
async def test_home_returns_active_live_match_without_action_receipt(status):
    from sqlalchemy.sql.elements import TextClause

    from goaletto.infrastructure.models import Club, Fixture, FixturePlan, Match

    database = club_database(NOW)
    row = database.row
    last_action = row.ownership.last_game_action_at
    away_id = uuid4()
    fixture_id = uuid4()
    plan = FixturePlan(
        id=fixture_id,
        competition="league",
        assigned_day=NOW.date(),
        round_number=3,
        home_club_id=row.club.id,
        away_club_id=away_id,
        neutral=False,
        possible_club_ids=[],
    )
    fixture = Fixture(
        id=fixture_id,
        home_club_id=row.club.id,
        away_club_id=away_id,
        scheduled_start_at=NOW - timedelta(minutes=10),
        actual_start_at=NOW - timedelta(minutes=10),
        status=status,
    )

    class LiveRows:
        def __init__(self, values):
            self._values = values

        def all(self):
            return self._values

    orig_scalar = row.scalar
    orig_scalars = row.scalars
    orig_execute = row.execute

    async def scalar(statement):
        if not isinstance(statement, TextClause):
            entity = statement.column_descriptions[0].get("entity")
            if entity is FixturePlan:
                return plan
        return await orig_scalar(statement)

    async def scalars(statement):
        entity = statement.column_descriptions[0].get("entity")
        if entity is Fixture:
            return LiveRows([fixture])
        return await orig_scalars(statement)

    async def execute(statement, params=None):
        if not isinstance(statement, TextClause):
            columns = [col.get("entity") for col in statement.column_descriptions]
            if columns == [Club, Club]:
                return LiveRows([(row.club.id, row.club.name), (away_id, "Ботофарм")])
            if columns == [Match, Match, Match]:
                return LiveRows([(fixture_id, 2, 1)])
        return await orig_execute(statement, params)

    row.scalar = scalar
    row.scalars = scalars
    row.execute = execute
    row.manager.timezone_name = "UTC"

    result = await web.load_home(database, TESTER, now=NOW)
    assert result["live_match"] is not None
    assert result["live_match"]["kickoff"] is not None
    assert result["live_match"] == {
        "id": str(fixture_id),
        "competition": "league",
        "home": "<Аврора>",
        "away": "Ботофарм",
        "day": NOW.date().isoformat(),
        "own": True,
        "can_open": True,
        "conditional": False,
        "venue": "home",
        "round": 3,
        "stage": None,
        "leg": None,
        "kickoff": result["live_match"]["kickoff"],
        "status": status,
        "focus": None,
        "intensity": None,
        "score": (2, 1),
        "winner": None,
        "aggregate": None,
        "penalties": None,
    }
    assert not row.added and not row.receipts
    assert row.ownership.last_game_action_at == last_action


async def test_http_home_requires_signed_allowlisted_identity_and_serves_assets():
    now = datetime.now(UTC)
    database = club_database(now)
    app = web.create_app(database, token=TOKEN, allowed_ids=frozenset({TESTER}))
    async with TestClient(TestServer(app)) as client:
        root = await client.get("/")
        assert root.status == 200
        assert "telegram-web-app.js" in await root.text()
        for path in (
            "/app.js",
            "/sections.js",
            "/tournaments.js",
            "/live.js",
            "/development.js",
            "/lineup.js",
            "/training.js",
            "/finance.js",
            "/facilities.js",
            "/market.js",
            "/app.css",
        ):
            assert (await client.get(path)).status == 200
        assert (await client.get("/api/v1/home")).status == 401
        disallowed = {"Authorization": signed_launch(signed_at=now, user_id=TESTER + 1)}
        assert (await client.get("/api/v1/home?club_id=123", headers=disallowed)).status == 403
        assert database.opens == 0
        authorized = {"Authorization": signed_launch(signed_at=now)}
        response = await client.get("/api/v1/home?club_id=foreign", headers=authorized)
        assert response.status == 200
        assert response.headers["Cache-Control"] == "no-store"
        assert "Access-Control-Allow-Origin" not in response.headers
        assert (await response.json())["club"]["name"] == "<Аврора>"
        assert (await client.post("/api/v1/home", headers=authorized)).status == 405


async def test_public_miniapp_requires_signed_launch_without_tester_allowlist():
    now = datetime.now(UTC)
    database = club_database(now)
    app = web.create_app(database, token=TOKEN, allowed_ids=None)
    async with TestClient(TestServer(app)) as client:
        assert (await client.get("/api/v1/home")).status == 401
        assert database.opens == 0
        authorized = {"Authorization": signed_launch(signed_at=now)}
        response = await client.get("/api/v1/home", headers=authorized)
        assert response.status == 200
        assert (await response.json())["club"]["name"] == "<Аврора>"


async def test_miniapp_launch_is_explicit_signed_and_stable(monkeypatch):
    from unittest.mock import AsyncMock

    now = datetime.now(UTC)
    database = club_database(now)
    accept = AsyncMock()
    monkeypatch.setattr(web, "accept_app_entry", accept)
    app = web.create_app(database, token=TOKEN, allowed_ids=None, entry_internal_ids=frozenset())
    async with TestClient(TestServer(app)) as client:
        headers = {"Authorization": signed_launch(signed_at=now)}
        assert (await client.get("/api/v1/home", headers=headers)).status == 200
        assert (await client.post("/api/v1/entry/open")).status == 401
        accept.assert_not_awaited()
        assert (await client.post("/api/v1/entry/open", headers=headers)).status == 204
        assert (await client.post("/api/v1/entry/open", headers=headers)).status == 204
        first, second = [call.kwargs for call in accept.await_args_list]
        assert first["launch"] == second["launch"]
        assert first["telegram_id"] == TESTER and not first["internal"]


async def test_miniapp_navigation_accepts_signed_known_screen_only(monkeypatch):
    from unittest.mock import AsyncMock

    now = datetime.now(UTC)
    database = club_database(now)
    recorder = AsyncMock()
    monkeypatch.setattr(web, "record_navigation", recorder)
    app = web.create_app(database, token=TOKEN, allowed_ids=frozenset({TESTER}))
    operation = uuid4()
    click = {"operation_id": str(operation), "screen": "squad"}
    headers = {"Authorization": signed_launch(signed_at=now)}
    async with TestClient(TestServer(app)) as client:
        path = "/api/v1/navigation"
        assert (await client.post(path, json=click)).status == 401
        assert (
            await client.post(path, json={**click, "screen": "unknown"}, headers=headers)
        ).status == 400
        recorder.assert_not_awaited()
        assert (await client.post(path, json=click, headers=headers)).status == 204
        assert recorder.await_args.args[:4] == (database, TESTER, operation, "squad")


@pytest.mark.parametrize(
    "chat_type,sender_id,expected",
    [("private", TESTER, "launch"), ("private", TESTER + 1, "denied"), ("group", TESTER, None)],
)
async def test_test_bot_webhook_accepts_telegram_and_handles_private_messages(
    chat_type, sender_id, expected
):
    from unittest.mock import AsyncMock

    from goaletto.miniapp.chat import SECRET_HEADER, WEBHOOK_PATH, register_chat

    now = datetime.now(UTC)
    app = web.create_app(club_database(now), token=TOKEN, allowed_ids=frozenset({TESTER}))
    bot = AsyncMock()
    secret = "RiverKing_Test_Secret"
    public_url = "https://preview.example/"
    register_chat(
        app, bot=bot, public_url=public_url, secret=secret, allowed_ids=frozenset({TESTER})
    )
    payload = {
        "update_id": 30,
        "message": {
            "message_id": 31,
            "date": int(now.timestamp()),
            "chat": {"type": chat_type, "id": sender_id},
            "from": {"id": sender_id, "first_name": "Test", "is_bot": False},
            "text": "/start",
        },
    }
    async with TestClient(TestServer(app)) as client:
        response = await client.post(WEBHOOK_PATH, json=payload)
        assert response.status == 401
        bot.send_message.assert_not_called()
        response = await client.post(WEBHOOK_PATH, json=payload, headers={SECRET_HEADER: secret})
        assert response.status == 200
        if expected is None:
            bot.send_message.assert_not_called()
        else:
            bot.send_message.assert_awaited_once()
            arguments = bot.send_message.await_args.kwargs
            assert arguments["chat_id"] == sender_id
            markup = arguments["reply_markup"]
            if expected == "launch":
                assert markup.inline_keyboard[0][0].web_app.url == public_url
            else:
                assert markup is None
                assert "доступа" in arguments["text"]
    bot.session.close.assert_awaited_once()


async def test_command_requires_signed_identity_and_same_origin(monkeypatch):
    from unittest.mock import AsyncMock
    from uuid import uuid4

    now = datetime.now(UTC)
    database = club_database(now)
    call = AsyncMock(return_value={"locale": "en"})
    monkeypatch.setattr(web, "execute_command", call)
    app = web.create_app(
        database, token=TOKEN, allowed_ids=frozenset({TESTER}), public_origin="https://app.test"
    )
    payload = {
        "operation_id": str(uuid4()),
        "ownership_id": str(uuid4()),
        "kind": "settings.language",
        "params": {"desired": "en"},
    }
    path = "/api/v1/commands"
    authorization = signed_launch(signed_at=now)
    async with TestClient(TestServer(app)) as client:
        response = await client.post(path, json=payload)
        assert response.status == 401
        response = await client.post(
            path,
            json=payload,
            headers={"Authorization": authorization, "Origin": "https://other.test"},
        )
        assert response.status == 403
        call.assert_not_called()
        response = await client.post(
            path,
            json=payload,
            headers={"Authorization": authorization, "Origin": "https://app.test"},
        )
        assert response.status == 200
        assert await response.json() == {
            "operation_id": payload["operation_id"],
            "kind": "settings.language",
            "result": {"locale": "en"},
        }
        assert call.await_args.args[1] == TESTER


async def test_test_bot_dispatches_native_command_and_preserves_deep_link():
    from unittest.mock import AsyncMock

    from goaletto.miniapp.chat import SECRET_HEADER, WEBHOOK_PATH, register_chat

    now = datetime.now(UTC)
    app = web.create_app(club_database(now), token=TOKEN, allowed_ids=frozenset({TESTER}))
    bot = AsyncMock()
    dispatcher = AsyncMock()
    dispatcher.feed_update.return_value = None
    register_chat(
        app,
        bot=bot,
        dispatcher=dispatcher,
        public_url="https://preview.example/",
        secret="RiverKing_Test_Secret",
        allowed_ids=frozenset({TESTER}),
    )
    payload = {
        "update_id": 31,
        "message": {
            "message_id": 32,
            "date": int(now.timestamp()),
            "chat": {"type": "private", "id": TESTER},
            "from": {"id": TESTER, "first_name": "Test", "is_bot": False},
            "text": "/club",
        },
    }
    headers = {SECRET_HEADER: "RiverKing_Test_Secret"}
    async with TestClient(TestServer(app)) as client:
        response = await client.post(WEBHOOK_PATH, json=payload, headers=headers)
        assert response.status == 200
        dispatcher.feed_update.assert_awaited_once()
        bot.send_message.assert_not_awaited()
        payload["message"]["text"] = "/start app_calendar"
        response = await client.post(WEBHOOK_PATH, json=payload, headers=headers)
        assert response.status == 200
        dispatcher.feed_update.assert_awaited_once()
        keyboard = bot.send_message.await_args.kwargs["reply_markup"]
        assert (
            keyboard.inline_keyboard[0][0].web_app.url == "https://preview.example/?view=calendar"
        )


async def test_native_start_keeps_club_offers_and_adds_optional_mini_app_button(monkeypatch):
    from datetime import UTC, datetime
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from aiogram.filters import CommandObject

    from goaletto.bot import entry_router

    @asynccontextmanager
    async def transaction():
        yield object()

    monkeypatch.setattr(
        entry_router,
        "begin_game",
        AsyncMock(return_value=SimpleNamespace(club_id=None, offers=(), claim_blocked_until=None)),
    )
    user_message = SimpleNamespace(
        from_user=SimpleNamespace(id=TESTER),
        chat=SimpleNamespace(type="private"),
        answer=AsyncMock(),
        date=datetime.now(UTC),
    )
    database = SimpleNamespace(transaction=transaction)
    update = SimpleNamespace(update_id=1)
    command = CommandObject(command="start")
    await entry_router.game_start(user_message, database, update, command)
    keyboard = user_message.answer.await_args.kwargs["reply_markup"].inline_keyboard
    assert keyboard[0][0].callback_data == "en:o:1"

    await entry_router.game_start(
        user_message, database, update, command, miniapp_start_url="https://preview.example/"
    )
    linked = user_message.answer.await_args.kwargs["reply_markup"].inline_keyboard
    assert linked[0][0].web_app.url == "https://preview.example/"
    assert linked[1:] == keyboard
