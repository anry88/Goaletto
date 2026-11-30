"""Serve the production Mini App while the Goaletto bot continues polling."""

import argparse
import asyncio
import logging
from os import environ
from urllib.parse import urlsplit

from aiogram import Bot
from aiohttp import web
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError, SQLAlchemyError

from goaletto.config import Settings
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import DataProtection
from goaletto.miniapp.web import RESPONSE_HEADERS, create_app

GOALETTO_BOT_ID = "8941820906"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18766)
    parser.add_argument("--enable-stars", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    token = settings.bot_token.get_secret_value()
    bot_id, separator, secret = token.partition(":")
    if bot_id != GOALETTO_BOT_ID or not separator or not secret:
        parser.error("Set the production Goaletto bot token")
    try:
        database_url = make_url(settings.database_url.get_secret_value())
        origin = urlsplit(environ.get("GOALETTO_MINIAPP_PUBLIC_URL", "").rstrip("/"))
        port = origin.port
    except (ArgumentError, ValueError):
        parser.error("Invalid Mini App origin or database configuration")
    if (
        settings.environment != "production"
        or not settings.game_enabled
        or database_url.drivername != "postgresql+asyncpg"
        or database_url.database != "goaletto"
    ):
        parser.error("Mini App production requires the production Goaletto world")
    if (
        origin.scheme != "https"
        or not origin.hostname
        or origin.username is not None
        or port is not None
        or origin.path
        or origin.query
        or origin.fragment
    ):
        parser.error("Set GOALETTO_MINIAPP_PUBLIC_URL to a public HTTPS origin")
    payment_support = bool(settings.outbox_enabled and settings.payments_admin_chat_id)
    if args.enable_stars and not (payment_support and settings.payments_enabled):
        parser.error("Stars requires enabled payments, support and outbox")

    logging.basicConfig(level=settings.log_level)
    database = Database(settings)
    invoice_bot = Bot(token) if args.enable_stars else None
    app = create_app(
        database,
        token=token,
        allowed_ids=settings.allowed_telegram_ids or None,
        public_origin=origin.geturl(),
        invoice_bot=invoice_bot,
        payment_support_enabled=payment_support,
        entry_internal_ids=settings.internal_telegram_ids,
    )

    async def database_ready() -> bool:
        try:
            async with asyncio.timeout(3), database.read_transaction() as session:
                protected_at = await session.scalar(
                    select(DataProtection.protected_at).where(DataProtection.id == 1)
                )
                return protected_at is not None
        except (OSError, SQLAlchemyError, TimeoutError):
            return False

    async def check_database(_: web.Application) -> None:
        if not await database_ready():
            raise web.GracefulExit("Protected Goaletto production database unavailable")

    async def health(_: web.Request) -> web.Response:
        ready = await database_ready()
        return web.json_response(
            {"ok": ready}, status=200 if ready else 503, headers=RESPONSE_HEADERS
        )

    async def close(_: web.Application) -> None:
        if invoice_bot:
            await invoice_bot.session.close()
        await database.close()

    app.on_startup.append(check_database)
    app.on_cleanup.append(close)
    app.router.add_get("/healthz", health)
    web.run_app(app, host="0.0.0.0", port=args.port, access_log=None)


if __name__ == "__main__":
    main()
