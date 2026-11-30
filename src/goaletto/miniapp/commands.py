"""Versioned Mini App command adapter. Gameplay stays in the shared services."""

import hashlib
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid5

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    TypeAdapter,
    create_model,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from goaletto.application import (
    academy,
    candidates,
    club_country,
    club_rename,
    feedback,
    friendly,
    kickoff_preferences,
    language,
    lineup,
    live_commands,
    market,
    notification_preferences,
    player_release,
    scouting,
    stadium,
    staff_career,
    staff_changes,
    stars,
    training,
)
from goaletto.application.game_actions import Actor, PermissionDenied, allocation_lock, owned_club
from goaletto.config import Settings
from goaletto.domain.lineup import MAX_BENCH_PLAYERS, StarterPick
from goaletto.domain.training import Focus, Intensity
from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import AnalyticsManager, Manager, MiniAppCommandReceipt

COMMAND_NAMESPACE = UUID("c675b399-94c7-433c-b5ac-ebed4059df20")
JSON_VALUE: TypeAdapter[dict[str, Any]] = TypeAdapter(dict[str, Any])
Nonnegative = Annotated[StrictInt, Field(ge=0, lt=2**63)]
Positive = Annotated[StrictInt, Field(gt=0, lt=2**63)]
ShortText = Annotated[StrictStr, Field(min_length=1, max_length=80)]


def _decimal_amount(value: Any) -> Any:
    if isinstance(value, str):
        if len(value) > 19 or not value.isascii() or not value.isdecimal():
            raise ValueError("Invalid decimal amount")
        return int(value)
    return value


MarketAmount = Annotated[Nonnegative, BeforeValidator(_decimal_amount)]
PositiveMarketAmount = Annotated[Positive, BeforeValidator(_decimal_amount)]


class CommandConflict(ValueError):
    """An already used operation ID was supplied with different arguments."""


class StaleOwnership(PermissionDenied):
    """The request was created for a different ownership period."""


class CommandRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: UUID
    ownership_id: UUID | None
    kind: Annotated[StrictStr, Field(min_length=1, max_length=48)]
    params: dict[str, Any]


class LineupParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    starters: list[StarterPick] = Field(min_length=11, max_length=11)
    bench: list[UUID] = Field(max_length=MAX_BENCH_PLAYERS)
    formation: ShortText
    captain_id: UUID
    tactic: ShortText
    mentality: ShortText
    expected_version: Nonnegative


async def _save_lineup(
    session: AsyncSession,
    actor: Actor,
    **params: Any,
) -> lineup.SaveResult:
    params["starters"] = tuple(StarterPick(**item) for item in params["starters"])
    params["bench"] = tuple(params["bench"])
    return await lineup.save_lineup(session, actor, lineup.LineupInput(**params))


@dataclass(frozen=True)
class Spec:
    model: type[BaseModel]
    service: Callable[..., Awaitable[Any]]
    output: tuple[str, ...] = ()
    ownership: str | None = None
    with_time: bool = False
    scalar: str | None = None
    account: bool = False


def _spec(
    service: Callable[..., Awaitable[Any]],
    fields: dict[str, Any],
    *output: str,
    ownership: str | None = None,
    with_time: bool = False,
    scalar: str | None = None,
    account: bool = False,
) -> Spec:
    definitions: dict[str, Any] = {
        key: value if isinstance(value, tuple) else (value, ...) for key, value in fields.items()
    }
    model = create_model(
        f"{service.__module__}.{service.__name__}",
        __config__=ConfigDict(extra="forbid"),
        **definitions,
    )
    return Spec(model, service, output, ownership, with_time, scalar, account)


async def _open_feedback(session: AsyncSession, actor: Actor) -> feedback.PromptOutcome:
    config = Settings()
    settings = feedback.FeedbackSettings(
        config.feedback_enabled,
        config.feedback_comment_retention_days,
        config.feedback_cooldown_days,
    )
    current = await feedback.resume_automatic_prompt(session, actor, actor.at, settings=settings)
    return current or await feedback.open_prompt(
        session, actor, slug=feedback.MANUAL_CAMPAIGN_SLUG, settings=settings, at=actor.at
    )


async def _payment_support(
    session: AsyncSession, actor: Actor, payment_id: UUID, reason: str
) -> Any:
    return await stars.support(
        session, actor.telegram_id, payment_id, reason, Settings().payments_admin_chat_id, actor.at
    )


async def _payment_answer(session: AsyncSession, actor: Actor, request_id: UUID, text: str) -> None:
    await stars.support_answer(session, actor.telegram_id, request_id, text, actor.at)


COMMANDS: dict[str, Spec] = {
    "lineup.save": Spec(LineupParams, _save_lineup, ("command_id", "version", "warnings")),
    "lineup.swap": _spec(
        lineup.swap_and_save,
        {
            "outgoing_id": UUID,
            "incoming_id": UUID,
            "slot_position": ShortText,
            "expected_version": Nonnegative,
        },
        "command_id",
        "version",
        "warnings",
    ),
    "training.select": _spec(
        training.select_training,
        {
            "week": AwareDatetime,
            "focus": Focus,
            "intensity": Intensity,
            "executor_id": (UUID | None, None),
        },
        "id",
        "status",
        "due_at",
        ownership="ownership_id",
    ),
    "training.cancel": _spec(training.cancel_training, {"plan_id": UUID}, ownership="ownership_id"),
    "market.list": _spec(
        market.list_player,
        {"person_id": UUID, "price": PositiveMarketAmount},
        "id",
        "status",
        ownership="ownership_id",
    ),
    "market.bid": _spec(
        market.place_bid,
        {
            "auction_id": UUID,
            "amount": PositiveMarketAmount,
            "expected_minimum": (PositiveMarketAmount | None, None),
        },
        "accepted",
        "reason",
        ownership="ownership_id",
    ),
    "market.withdraw": _spec(
        market.withdraw_listing, {"auction_id": UUID}, "id", "status", ownership="ownership_id"
    ),
    "candidate.sign": _spec(
        candidates.sign_candidate,
        {
            "person_id": UUID,
            "quoted_fee": MarketAmount,
            "expected_outgoing": (UUID | None, None),
            "expected_wage": (PositiveMarketAmount | None, None),
            "expected_offer_at": (AwareDatetime | None, None),
        },
        "person_id",
        ownership="ownership_id",
        with_time=True,
    ),
    "staff.quote": _spec(
        staff_changes.quote_change,
        {
            "incoming_id": (UUID | None, None),
            "outgoing_id": (UUID | None, None),
            "quoted_fee": (Nonnegative | None, None),
        },
        "id",
        "role",
        "terms",
        "created_at",
        ownership="ownership_id",
    ),
    "staff.confirm": _spec(
        staff_changes.execute_change, {"quote_id": UUID}, "id", "executed_at", with_time=True
    ),
    "staff.decline": _spec(staff_career.decline_offer, {"person_id": UUID}, ownership="owner_id"),
    "scout.start": _spec(
        scouting.start_search,
        {
            "scout_id": UUID,
            "position": ShortText,
            "days": Literal[4, 8, 12, 16],
            "quoted_fee": Nonnegative,
        },
        "id",
        "status",
        ownership="ownership_id",
    ),
    "scout.cancel": _spec(scouting.cancel_search, {"mission_id": UUID}, ownership="ownership_id"),
    "scout.sign": _spec(
        scouting.sign_finding,
        {"person_id": UUID, "quoted_fee": Nonnegative},
        "person_id",
        ownership="ownership_id",
    ),
    "scout.decline": _spec(scouting.decline_finding, {"person_id": UUID}, ownership="ownership_id"),
    "academy.upgrade": _spec(
        academy.upgrade_academy,
        {"expected_level": Positive},
        ownership="ownership_id",
        scalar="level",
    ),
    "academy.sign": _spec(
        academy.sign_candidate,
        {"slot": Positive, "season_id": UUID},
        ownership="ownership_id",
        scalar="person_id",
    ),
    "stadium.expand": _spec(
        stadium.order_expansion,
        {"capacity": Positive},
        "id",
        "status",
        ownership="ownership_id",
    ),
    "friendly.schedule": _spec(
        friendly.schedule_friendly, {"away_club_id": UUID, "day": date}, "id"
    ),
    "friendly.invite": _spec(
        friendly.invite_friendly,
        {"away_club_id": UUID, "day": date},
        "id",
        "status",
    ),
    "friendly.respond": _spec(
        friendly.respond_friendly,
        {"invitation_id": UUID, "accept": StrictBool},
        "id",
        "status",
    ),
    "club.country": _spec(
        club_country.choose, {"country_code": ShortText}, "country_code", ownership="ownership_id"
    ),
    "club.rename.action": _spec(
        club_rename.action,
        {"kind": ShortText, "draft_id": (UUID | None, None)},
        "state",
        "draft_id",
        "candidate",
        "name",
        ownership="ownership_id",
    ),
    "club.rename.submit": _spec(
        club_rename.submit,
        {"value": ShortText, "expected_draft_id": (UUID | None, None)},
        "state",
        "draft_id",
        "candidate",
        "name",
    ),
    "settings.kickoff": _spec(
        kickoff_preferences.set_kickoff_preference,
        {"zone": (ShortText | None, None), "minute": (Nonnegative | None, None)},
        "timezone_name",
        "preferred_kickoff_minute",
    ),
    "settings.reminders": _spec(
        notification_preferences.set_reminders_enabled,
        {"enabled": StrictBool},
        "reminders_enabled",
        ownership="ownership_id",
    ),
    "settings.language": _spec(
        language.set_language, {"desired": Literal["ru", "en"]}, scalar="locale"
    ),
    "player.release.quote": _spec(
        player_release.quote_release,
        {"person_id": UUID},
        "id",
        "compensation",
        "created_at",
        ownership="ownership_id",
    ),
    "player.release.confirm": _spec(
        player_release.confirm_release, {"release_id": UUID}, "id", "confirmed_at"
    ),
    "stars.order": _spec(
        stars.create_order,
        {"product": Literal["rename", "vip"]},
        "id",
        "product",
        "status",
        "amount",
        "currency",
        "expires_at",
        ownership="owner_id",
    ),
    "stars.support": _spec(
        _payment_support,
        {"payment_id": UUID, "reason": Annotated[StrictStr, Field(min_length=1, max_length=1000)]},
        "id",
        "status",
        account=True,
    ),
    "stars.support.answer": _spec(
        _payment_answer,
        {"request_id": UUID, "text": Annotated[StrictStr, Field(min_length=1, max_length=1000)]},
        account=True,
    ),
    "feedback.open": _spec(_open_feedback, {}, "response_id", "status", account=True),
    "feedback.answer": _spec(
        feedback.answer_with_reason,
        {"response_id": UUID, "reason_code": ShortText},
        "applied",
        "status",
        "reason",
        with_time=True,
        account=True,
    ),
    "feedback.skip": _spec(
        feedback.skip_prompt, {"response_id": UUID}, "status", with_time=True, account=True
    ),
    "feedback.opt_out": _spec(
        feedback.opt_out, {"response_id": UUID}, "status", with_time=True, account=True
    ),
    "feedback.comment": _spec(
        feedback.save_comment,
        {"response_id": UUID, "text": Annotated[StrictStr, Field(max_length=500)]},
        "applied",
        with_time=True,
        account=True,
    ),
    "feedback.comment.skip": _spec(
        feedback.skip_comment, {"response_id": UUID}, scalar="applied", with_time=True, account=True
    ),
    "match.command": _spec(
        live_commands.accept_live_command,
        {
            "match_id": UUID,
            "target": Nonnegative,
            "halftime": StrictBool,
            "kind": Literal["substitution", "tactics", "mentality", "instruction"],
            "payload": dict[ShortText, ShortText],
        },
        "id",
        "status",
        "tick",
        ownership="ownership_id",
    ),
}


async def execute_command(
    database: Database, telegram_id: int, request: CommandRequest
) -> dict[str, Any]:
    spec = COMMANDS.get(request.kind)
    if spec is None:
        raise ValueError("Unknown command")
    params = spec.model.model_validate(request.params)
    canonical = params.model_dump(mode="json")
    # Keep the canonical payload of requests that predate quote pinning.
    if request.kind == "club.rename.submit" and canonical.get("expected_draft_id") is None:
        canonical.pop("expected_draft_id", None)
    if request.kind in ("market.bid", "candidate.sign"):
        for name in ("expected_minimum", "expected_wage", "expected_offer_at"):
            if canonical.get(name) is None:
                canonical.pop(name, None)
    payload = json.dumps(canonical, sort_keys=True, separators=(",", ":"), allow_nan=False)
    digest = hashlib.sha256(payload.encode()).hexdigest()
    operation = uuid5(COMMAND_NAMESPACE, f"{telegram_id}:{request.operation_id}")
    async with database.transaction() as session:
        await allocation_lock(session)
        now = datetime.now(UTC)
        manager = await session.scalar(select(Manager).where(Manager.telegram_id == telegram_id))
        if manager is None:
            raise StaleOwnership("No current manager")
        analytics_id = await session.scalar(
            select(AnalyticsManager.id).where(AnalyticsManager.manager_id == manager.id)
        )
        actor = Actor(manager.id, telegram_id, analytics_id, operation, now, source="miniapp")
        ownership_id = None
        if not spec.account:
            try:
                ownership, _ = await owned_club(session, actor)
            except PermissionDenied as exc:
                raise StaleOwnership("No current ownership") from exc
            ownership_id = ownership.id
        if ownership_id != request.ownership_id:
            raise StaleOwnership("Ownership scope changed")
        previous = await session.get(MiniAppCommandReceipt, operation)
        if previous is not None:
            if (
                previous.manager_id,
                previous.ownership_id,
                previous.kind,
                previous.request_hash,
            ) != (manager.id, ownership_id, request.kind, digest):
                raise CommandConflict("Operation has different arguments")
            return previous.result
        kwargs = params.model_dump()
        if spec.ownership:
            kwargs[spec.ownership] = ownership_id
        if spec.with_time:
            kwargs["at"] = now
        result = await spec.service(session, actor, **kwargs)
        if spec.scalar:
            reply = {spec.scalar: result}
        else:
            reply = {field: getattr(result, field) for field in spec.output}
        result_json: dict[str, Any] = JSON_VALUE.dump_python(reply, mode="json")
        session.add(
            MiniAppCommandReceipt(
                operation_id=operation,
                manager_id=manager.id,
                ownership_id=ownership_id,
                kind=request.kind,
                request_hash=digest,
                result=result_json,
                accepted_at=now,
            )
        )
        return result_json
