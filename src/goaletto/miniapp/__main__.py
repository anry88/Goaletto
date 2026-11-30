"""Run the closed RiverKing Test preview against the local Goaletto world."""

import argparse
import asyncio
from pathlib import Path

from aiohttp import web
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError, SQLAlchemyError

from goaletto.config import Settings
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import DataProtection
from goaletto.miniapp.web import create_app

RIVERKING_TEST_BOT_ID = "7216791126"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--riverking-config", required=True, type=Path)
    parser.add_argument("--port", default=18766, type=int)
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
    # The RiverKing Test admin is the only account enabled for this preview.
    app = create_app(database, token=token, allowed_ids=frozenset({admin}))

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
