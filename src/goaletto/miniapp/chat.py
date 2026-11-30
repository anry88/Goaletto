"""Reply to messages sent to the closed test bot."""

import logging
from secrets import compare_digest

from aiogram import Bot, Dispatcher
from aiogram.dispatcher.event.bases import UNHANDLED
from aiogram.enums import ChatType
from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from aiohttp import web

WEBHOOK_PATH = "/telegram/webhook"
SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token"
LINK_VIEWS = frozenset(
    {
        "home",
        "match",
        "calendar",
        "squad",
        "lineup",
        "training",
        "market",
        "free-agents",
        "staff",
        "staff-market",
        "scout",
        "academy",
        "stadium",
        "finances",
        "friendly",
        "history",
        "seasons",
        "standings",
        "settings",
        "country",
        "rename",
        "stars",
        "help",
        "feedback",
    }
)
logger = logging.getLogger(__name__)


def register_chat(
    app: web.Application,
    *,
    bot: Bot,
    public_url: str,
    secret: str,
    allowed_ids: frozenset[int],
    dispatcher: Dispatcher | None = None,
    payments_admin_chat_id: int = 0,
) -> None:
    expected = secret.encode()

    def keyboard(view: str) -> InlineKeyboardMarkup:
        url = f"{public_url}?view={view}" if view else public_url
        return InlineKeyboardMarkup(
            inline_keyboard=[[InlineKeyboardButton(text="Goaletto", web_app=WebAppInfo(url=url))]]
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
        payment_message = update.message
        if dispatcher is not None and (
            update.pre_checkout_query is not None
            or (
                payment_message is not None
                and (
                    (
                        payment_message.chat.type == ChatType.PRIVATE
                        and (payment_message.successful_payment or payment_message.refunded_payment)
                    )
                    or (
                        payment_message.chat.id == payments_admin_chat_id
                        and (payment_message.text or "").split(" ", 1)[0].split("@")[0]
                        in {"/refund", "/reject", "/ask"}
                    )
                )
            )
        ):
            try:
                await dispatcher.feed_update(bot, update, miniapp_start_url=public_url)
            except TelegramAPIError as exc:
                logger.warning("Test payment update unavailable (%s)", type(exc).__name__)
                return web.Response(status=503)
            return web.Response()
        callback = update.callback_query
        message = update.message or (callback.message if callback else None)
        sender = (
            callback.from_user
            if callback
            else (update.message.from_user if update.message else None)
        )
        if (
            message is None
            or message.chat.type != ChatType.PRIVATE
            or sender is None
            or sender.is_bot
        ):
            return web.Response()
        allowed = sender.id in allowed_ids
        english = (sender.language_code or "").startswith("en")
        route = ""
        if update.message and update.message.text:
            head, _, args = update.message.text.partition(" ")
            target = args.strip().removeprefix("app_")
            if (
                head.split("@", 1)[0] == "/start"
                and args.startswith("app_")
                and target in LINK_VIEWS
            ):
                route = target
        try:
            if allowed and dispatcher is not None and not route:
                handled = await dispatcher.feed_update(bot, update, miniapp_start_url=public_url)
                if handled is not UNHANDLED:
                    return web.Response()
            if callback:
                await bot.answer_callback_query(callback.id)
                return web.Response()
        except TelegramForbiddenError:
            return web.Response()
        except TelegramAPIError as exc:
            logger.warning("Test bot dispatch unavailable (%s)", type(exc).__name__)
            return web.Response(status=503)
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
                reply_markup=keyboard(route) if allowed else None,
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
