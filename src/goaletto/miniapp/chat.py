"""Reply to messages sent to the closed test bot."""

import logging
from secrets import compare_digest

from aiogram import Bot
from aiogram.enums import ChatType
from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from aiohttp import web

WEBHOOK_PATH = "/telegram/webhook"
SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token"
logger = logging.getLogger(__name__)


def register_chat(
    app: web.Application,
    *,
    bot: Bot,
    public_url: str,
    secret: str,
    allowed_ids: frozenset[int],
) -> None:
    expected = secret.encode()
    keyboard = InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="Goaletto", web_app=WebAppInfo(url=public_url))]
        ]
    )

    async def receive(request: web.Request) -> web.Response:
        headers = request.headers.getall(SECRET_HEADER, [])
        if (
            len(headers) != 1
            or not headers[0].isascii()
            or not compare_digest(headers[0].encode(), expected)
        ):
            return web.Response(status=401)
        try:
            update = Update.model_validate(await request.json())
        except ValueError:
            return web.Response(status=400)
        message = update.message
        if (
            message is None
            or message.chat.type != ChatType.PRIVATE
            or message.from_user is None
            or message.from_user.is_bot
        ):
            return web.Response()
        allowed = message.from_user.id in allowed_ids
        english = (message.from_user.language_code or "").startswith("en")
        if allowed:
            text = (
                "Open the Goaletto test app using the button."
                if english
                else ("Откройте тестовое приложение Goaletto по кнопке.")
            )
        else:
            text = (
                "This account is outside the closed Goaletto test."
                if english
                else ("У этого аккаунта пока нет доступа к закрытому тесту Goaletto.")
            )
        try:
            await bot.send_message(
                chat_id=message.chat.id,
                text=text,
                reply_markup=keyboard if allowed else None,
                request_timeout=8,
            )
        except TelegramForbiddenError:
            return web.Response()
        except TelegramAPIError as exc:
            logger.warning("Test bot reply unavailable (%s)", type(exc).__name__)
            return web.Response(status=503)
        logger.info("Test bot reply accepted for an %s account", "allowed" if allowed else "other")
        return web.Response()

    async def close(_: web.Application) -> None:
        await bot.session.close()

    app.router.add_post(WEBHOOK_PATH, receive)
    app.on_cleanup.append(close)
