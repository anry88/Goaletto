"""Run the closed RiverKing Test preview against the local Goaletto world."""

import argparse
import asyncio
import logging
import re
from os import environ
from pathlib import Path
from urllib.parse import urlsplit

from aiogram import Bot
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiohttp import web
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError, SQLAlchemyError

from goaletto.bot.main import build_dispatcher
from goaletto.config import Settings
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import DataProtection
from goaletto.miniapp.chat import register_chat
from goaletto.miniapp.web import create_app

RIVERKING_TEST_BOT_ID = "7216791126"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--riverking-config", required=True, type=Path)
    parser.add_argument("--port", default=18766, type=int)
    parser.add_argument("--public-url", help="HTTPS origin for the test bot's chat buttons")
    parser.add_argument(
        "--enable-stars", action="store_true", help="Enable live Stars for this test bot"
    )
    args = parser.parse_args()
    try:
        config = dict(
            line.split("=", 1)
            for raw in args.riverking_config.read_text().splitlines()
            if (line := raw.strip()) and not line.startswith(("#", "!")) and "=" in line
        )
        token = config["BOT_TOKEN"].strip()
        bot_id, separator, secret = token.partition(":")
        admin = int(config["ADMIN_TG_ID"])
        if bot_id != RIVERKING_TEST_BOT_ID or not separator or not secret or admin <= 0:
            raise ValueError
    except (OSError, KeyError, ValueError):
        parser.error("Provide config.properties for RiverKing Test with its bot and test admin")

    settings = Settings()
    try:
        url = make_url(settings.database_url.get_secret_value())
    except ArgumentError:
        parser.error("Invalid Goaletto development database configuration")
    if (
        settings.environment != "development"
        or url.drivername != "postgresql+asyncpg"
        or url.host not in {"127.0.0.1", "::1", "localhost"}
        or url.database != "goaletto"
        or url.query
    ):
        parser.error("Mini App preview requires the local Goaletto development database")

    database = Database(settings)
    allowed_ids = settings.allowed_telegram_ids | {admin}
    public_url = args.public_url.rstrip("/") if args.public_url else None
    if public_url:
        origin = urlsplit(public_url)
        if (
            origin.scheme != "https"
            or not origin.hostname
            or origin.username is not None
            or origin.path
            or origin.query
            or origin.fragment
        ):
            parser.error("--public-url must be an HTTPS origin")
        secret = environ.get("GOALETTO_MINIAPP_WEBHOOK_SECRET", "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{16,256}", secret):
            parser.error("Set GOALETTO_MINIAPP_WEBHOOK_SECRET to a strong Telegram webhook secret")
    payment_support = bool(
        public_url and settings.payments_admin_chat_id and settings.outbox_enabled
    )
    if args.enable_stars and (not payment_support or not settings.payments_enabled):
        parser.error(
            "Stars requires a public webhook, enabled payments, payment support and outbox"
        )
    bot = (
        Bot(token, default=DefaultBotProperties(parse_mode=ParseMode.HTML)) if public_url else None
    )
    app = create_app(
        database,
        token=token,
        allowed_ids=allowed_ids,
        public_origin=public_url,
        invoice_bot=bot if args.enable_stars else None,
        payment_support_enabled=payment_support,
    )
    if public_url and bot is not None:
        logging.basicConfig(level=logging.INFO)
        register_chat(
            app,
            bot=bot,
            public_url=public_url + "/",
            secret=secret,
            allowed_ids=allowed_ids,
            payments_admin_chat_id=settings.payments_admin_chat_id if payment_support else 0,
            dispatcher=build_dispatcher(
                database,
                game_enabled=True,
                allowed_telegram_ids=allowed_ids,
                internal_telegram_ids=allowed_ids,
                payments_enabled=args.enable_stars,
                payments_admin_chat_id=settings.payments_admin_chat_id if payment_support else 0,
            ),
        )

    async def check_database(_: web.Application) -> None:
        try:
            async with asyncio.timeout(5), database.read_transaction() as session:
                protected_at = await session.scalar(
                    select(DataProtection.protected_at).where(DataProtection.id == 1)
                )
        except (OSError, SQLAlchemyError, TimeoutError):
            raise SystemExit(
                "Goaletto development database is unavailable or needs migrations"
            ) from None
        if protected_at is not None:
            raise SystemExit("Mini App preview requires an unsealed Goaletto development database")

    async def close_database(_: web.Application) -> None:
        await database.close()

    app.on_startup.append(check_database)
    app.on_cleanup.append(close_database)
    web.run_app(app, host="127.0.0.1", port=args.port, access_log=None)


if __name__ == "__main__":
    main()
