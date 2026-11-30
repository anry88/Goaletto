"""Owned academy intakes: durable shortlists, paid upgrades and youth promotion."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid5

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from goaletto.application.analytics import Surface
from goaletto.application.game_actions import (
    Actor,
    PermissionDenied,
    allocation_lock,
    owned_club,
    user_effect,
)
from goaletto.application.money import debit_locked, locked_accounts
from goaletto.application.persons import AppearanceExhausted, NewPerson, create_person
from goaletto.domain.academy import (
    CANDIDATE_AGE,
    MAX_LEVEL,
    POLICY,
    academy_upkeep,
    candidate_count,
    improve_profile,
    sign_limit,
    skill_snapshot,
    upgrade_cost,
)
from goaletto.domain.academy import candidate as build_candidate
from goaletto.domain.finances import accrued_wage
from goaletto.domain.game_cycle import CYCLE_SECONDS, midnight
from goaletto.domain.training import POLICY_VERSION as TRAINING
from goaletto.domain.training import PROGRESS_KEYS
from goaletto.domain.world import SKILL_NAMES
from goaletto.infrastructure.models import (
    AcademyCandidate,
    AcademyIntake,
    AcademyProspect,
    AppearanceIdentity,
    AppearanceVariant,
    Club,
    ClubClaimReset,
    GameActionReceipt,
    LedgerEntry,
    Player,
    PlayerDevelopment,
    Season,
    SeasonClub,
)
from goaletto.portraits.whole import load_whole_catalog

ROSTER_LIMIT = 25


@dataclass(frozen=True)
class CandidateView:
    slot: int
    name: str
    age: int
    position: str
    alternatives: tuple[str, ...]
    skills: dict[str, int]
    caps: dict[str, int]
    status: str
    country_code: str | None = None
    id: UUID | None = None

    @property
    def high_potential(self) -> bool:
        return max(self.caps.values(), default=0) >= 12


@dataclass(frozen=True)
class AcademyScreen:
    club_name: str
    ownership_id: UUID
    level: int
    season_id: UUID
    available: int
    arrears: int
    upkeep: int
    next_upgrade_cost: int | None
    sign_limit: int
    signed: int
    roster_size: int
    candidates: tuple[CandidateView, ...]
    intake_open: bool = True
    signing_opens_at: datetime | None = None
    signing_closes_at: datetime | None = None


async def current_season(session: AsyncSession, club_id: UUID) -> Season:
    season = await session.scalar(
        select(Season)
        .join(SeasonClub, SeasonClub.season_id == Season.id)
        .where(SeasonClub.club_id == club_id, Season.status.in_(("scheduled", "active")))
        .order_by(Season.starts_at.desc(), Season.id)
        .limit(1)
    )
    if season is None:
        raise ValueError("Club has no current season")
    return season


def _academy_generation(
    club_id: UUID | InstrumentedAttribute[UUID], season_id: UUID | InstrumentedAttribute[UUID]
) -> Select[tuple[int]]:
    return (
        select(func.count())
        .select_from(ClubClaimReset)
        .where(ClubClaimReset.club_id == club_id, ClubClaimReset.season_id == season_id)
    )


async def ensure_intake(
    session: AsyncSession, club_id: UUID, season_id: UUID, level: int
) -> list[AcademyCandidate]:
    """Keep the same graduates; upgrades improve only unsigned, private profiles."""
    await allocation_lock(session)
    generation = await session.scalar(_academy_generation(club_id, season_id)) or 0
    intake = await session.get(AcademyIntake, (club_id, season_id, generation))
    if intake is None:
        intake = AcademyIntake(
            club_id=club_id, season_id=season_id, generation=generation, level=level
        )
        session.add(intake)
        await session.flush()
    rows = list(
        (
            await session.scalars(
                select(AcademyCandidate)
                .where(
                    AcademyCandidate.club_id == club_id,
                    AcademyCandidate.season_id == season_id,
                    AcademyCandidate.generation == generation,
                )
                .order_by(AcademyCandidate.slot)
            )
        ).all()
    )
    club = await session.get(Club, club_id)
    if club is None:
        raise ValueError("Unknown academy club")
    if level > intake.level:
        for row in rows:
            if row.status == "available":
                row.skills, row.caps = improve_profile(
                    row.skills, row.caps, row.position, intake.level, level
                )
        intake.level = level
    level = intake.level
    country = rows[0].country_code if rows else club.country_code
    occupied = {row.slot for row in rows}
    for slot in range(1, candidate_count(level) + 1):
        if slot in occupied:
            continue
        scope = uuid5(season_id, f"academy-claim:{generation}") if generation else season_id
        profile = build_candidate(club_id, scope, slot, level, country=country)
        session.add(
            AcademyCandidate(
                id=profile.person_id,
                club_id=club_id,
                season_id=season_id,
                slot=slot,
                generation=generation,
                policy_version=POLICY,
                name=profile.name,
                country_code=profile.country_code,
                age=profile.age,
                position=profile.position,
                alternative_positions=list(profile.alternatives),
                skills=skill_snapshot(profile.skills),
                caps=profile.caps,
                status="available",
                signed_at=None,
            )
        )
    await session.flush()
    return list(
        (
            await session.scalars(
                select(AcademyCandidate)
                .where(
                    AcademyCandidate.club_id == club_id,
                    AcademyCandidate.season_id == season_id,
                    AcademyCandidate.generation == generation,
                )
                .order_by(AcademyCandidate.slot)
            )
        ).all()
    )


async def ensure_prospects(
    session: AsyncSession, club: Club, season: Season
) -> list[AcademyProspect]:
    """Prepare a distinct, stable next-offseason cohort during the playing season."""
    await allocation_lock(session)
    generation = await session.scalar(_academy_generation(club.id, season.id)) or 0
    rows = list(
        (
            await session.scalars(
                select(AcademyProspect)
                .where(
                    AcademyProspect.club_id == club.id,
                    AcademyProspect.season_id == season.id,
                    AcademyProspect.generation == generation,
                )
                .order_by(AcademyProspect.slot)
            )
        ).all()
    )
    if any(row.graduation_season_id is not None for row in rows):
        raise ValueError("Academy prospects have already graduated")
    for row in rows:
        if row.level < club.academy_level:
            row.skills, row.caps = improve_profile(
                row.skills, row.caps, row.position, row.level, club.academy_level
            )
            row.level = club.academy_level
    country = rows[0].country_code if rows else club.country_code
    occupied = {row.slot for row in rows}
    scope = uuid5(
        season.id, f"academy-prospects-v1:{generation}" if generation else "academy-prospects-v1"
    )
    for slot in range(1, candidate_count(club.academy_level) + 1):
        if slot in occupied:
            continue
        profile = build_candidate(club.id, scope, slot, club.academy_level, country=country)
        row = AcademyProspect(
            id=profile.person_id,
            club_id=club.id,
            season_id=season.id,
            slot=slot,
            generation=generation,
            level=club.academy_level,
            name=profile.name,
            country_code=profile.country_code,
            position=profile.position,
            alternative_positions=list(profile.alternatives),
            skills=skill_snapshot(profile.skills),
            caps=profile.caps,
            graduation_season_id=None,
        )
        session.add(row)
        rows.append(row)
    await session.flush()
    return rows


async def graduate_prospects(
    session: AsyncSession, source_seasons: list[UUID], destinations: dict[UUID, UUID]
) -> None:
    """Carry the exact people to each club's actual destination season at rollover."""
    await allocation_lock(session)
    rows = (
        await session.scalars(
            select(AcademyProspect).where(
                AcademyProspect.season_id.in_(source_seasons),
                AcademyProspect.graduation_season_id.is_(None),
                AcademyProspect.generation
                == _academy_generation(
                    AcademyProspect.club_id, AcademyProspect.season_id
                ).scalar_subquery(),
            )
        )
    ).all()
    intakes: dict[tuple[UUID, UUID], AcademyIntake] = {}
    for row in rows:
        destination = destinations[row.club_id]
        key = (row.club_id, destination)
        if key not in intakes:
            if await session.get(AcademyIntake, (*key, 0)) is not None:
                raise ValueError("Destination academy intake already exists")
            intake = AcademyIntake(club_id=row.club_id, season_id=destination, level=row.level)
            session.add(intake)
            intakes[key] = intake
        if intakes[key].level != row.level:
            raise ValueError("Academy prospect levels disagree")
        session.add(
            AcademyCandidate(
                id=row.id,
                club_id=row.club_id,
                season_id=destination,
                slot=row.slot,
                policy_version=POLICY,
                name=row.name,
                country_code=row.country_code,
                age=CANDIDATE_AGE,
                position=row.position,
                alternative_positions=list(row.alternative_positions),
                skills=dict(row.skills),
                caps=dict(row.caps),
                status="available",
                signed_at=None,
            )
        )
        row.graduation_season_id = destination
    await session.flush()


async def _roster_size(session: AsyncSession, club_id: UUID) -> int:
    return int(
        await session.scalar(
            select(func.count()).select_from(Player).where(Player.club_id == club_id)
        )
        or 0
    )


def candidate_view(row: AcademyCandidate | AcademyProspect) -> CandidateView:
    return CandidateView(
        slot=row.slot,
        name=row.name,
        country_code=row.country_code,
        age=row.age if isinstance(row, AcademyCandidate) else CANDIDATE_AGE,
        position=row.position,
        alternatives=tuple(row.alternative_positions),
        skills=dict(row.skills),
        caps=dict(row.caps),
        status=row.status if isinstance(row, AcademyCandidate) else "prospect",
        id=row.id,
    )


async def load_academy(
    session: AsyncSession, actor: Actor, *, record: bool = True
) -> AcademyScreen:
    ownership, club = await owned_club(session, actor)
    account = (await locked_accounts(session, club.id))[club.id]
    season = await current_season(session, club.id)
    intake_open = (
        season.status == "scheduled"
        and season.cycle_epoch is not None
        and actor.at < midnight(season.cycle_epoch)
    )
    if intake_open:
        rows = await ensure_intake(session, club.id, season.id, club.academy_level)
        views = tuple(candidate_view(row) for row in rows)
        signed = sum(1 for row in rows if row.status == "signed")
    else:
        views = tuple(candidate_view(row) for row in await ensure_prospects(session, club, season))
        signed = 0
    roster = await _roster_size(session, club.id)
    if record:
        await user_effect(
            session, actor, "academy_opened", Surface.CLUB, ownership=ownership, club_id=club.id
        )
    return AcademyScreen(
        club_name=club.name,
        ownership_id=ownership.id,
        level=club.academy_level,
        season_id=season.id,
        available=account.available,
        arrears=account.record.arrears,
        upkeep=academy_upkeep(club.academy_level),
        next_upgrade_cost=(
            upgrade_cost(club.academy_level) if club.academy_level < MAX_LEVEL else None
        ),
        sign_limit=sign_limit(club.academy_level),
        signed=signed,
        roster_size=roster,
        candidates=views,
        intake_open=intake_open,
        signing_opens_at=None if intake_open else season.ends_at,
        signing_closes_at=midnight(season.cycle_epoch)
        if intake_open and season.cycle_epoch is not None
        else None,
    )


async def upgrade_academy(
    session: AsyncSession, actor: Actor, ownership_id: UUID, *, expected_level: int | None = None
) -> int:
    ownership, club = await owned_club(session, actor)
    if ownership.id != ownership_id:
        raise PermissionDenied("Academy button belongs to an earlier owner")
    applied = await session.get(GameActionReceipt, (actor.operation_id, 0))
    if applied is not None:
        if (
            applied.kind != "academy_upgraded"
            or applied.manager_id != actor.manager_id
            or applied.ownership_id != ownership.id
            or applied.club_id != club.id
        ):
            raise PermissionDenied("Action identity was reused with a different scope")
        return club.academy_level
    if expected_level is not None and expected_level != club.academy_level:
        raise ValueError("Academy upgrade price changed; refresh the screen")
    if club.academy_level >= MAX_LEVEL:
        raise ValueError("Academy is already at maximum level")
    cost = upgrade_cost(club.academy_level)
    account = (await locked_accounts(session, club.id))[club.id]
    await debit_locked(
        session,
        account,
        f"academy:upgrade:{actor.operation_id}",
        "academy_upgrade",
        cost,
        actor.at,
        details={
            "ownership_id": str(ownership.id),
            "from": club.academy_level,
            "to": club.academy_level + 1,
        },
    )
    club.academy_level += 1
    await session.flush()
    season = await current_season(session, club.id)
    if (
        season.status == "scheduled"
        and season.cycle_epoch is not None
        and actor.at < midnight(season.cycle_epoch)
    ):
        await ensure_intake(session, club.id, season.id, club.academy_level)
    else:
        await ensure_prospects(session, club, season)
    await user_effect(
        session, actor, "academy_upgraded", Surface.CLUB, ownership=ownership, club_id=club.id
    )
    return club.academy_level


async def sign_candidate(
    session: AsyncSession,
    actor: Actor,
    ownership_id: UUID,
    slot: int,
    *,
    season_id: UUID | None = None,
) -> UUID:
    ownership, club = await owned_club(session, actor)
    if ownership.id != ownership_id:
        raise PermissionDenied("Academy button belongs to an earlier owner")
    season = await current_season(session, club.id)
    if season_id is not None and season.id != season_id:
        raise ValueError("Academy button belongs to another season")
    if (
        season.status != "scheduled"
        or season.cycle_epoch is None
        or actor.at >= midnight(season.cycle_epoch)
    ):
        raise ValueError("Academy intake is open only in the offseason")
    rows = await ensure_intake(session, club.id, season.id, club.academy_level)
    row = next((item for item in rows if item.slot == slot), None)
    if row is None:
        raise ValueError("Unknown academy candidate")
    if row.status == "signed":
        return row.id
    if row.status != "available":
        raise ValueError("Candidate is no longer available")
    intake = await session.get(AcademyIntake, (club.id, season.id, row.generation))
    assert intake is not None
    if sum(1 for item in rows if item.status == "signed") >= sign_limit(intake.level):
        raise ValueError("Academy signing limit reached for the season")
    if await _roster_size(session, club.id) >= ROSTER_LIMIT:
        raise ValueError("Squad limit reached")
    person_id = await _materialize(session, row, season, club.id, actor.at)
    row.status, row.signed_at = "signed", actor.at
    await session.flush()
    await user_effect(
        session,
        actor,
        "academy_candidate_signed",
        Surface.CLUB,
        ownership=ownership,
        club_id=club.id,
    )
    return person_id


async def _materialize(
    session: AsyncSession, row: AcademyCandidate, season: Season, club_id: UUID | None, at: datetime
) -> UUID:
    variants = await _youth_variants(session)
    person = await create_person(
        session,
        NewPerson(
            id=row.id,
            creation_key=f"{POLICY}:{row.club_id}:{row.season_id}:{row.slot}",
            name=row.name,
            country_code=row.country_code,
            age=CANDIDATE_AGE,
            career="player",
            origin_bank="players",
            eligible_variant_ids=variants,
            home_league_set_id=season.league_set_id,
        ),
    )
    person.age_applied_for_season_id = season.id
    from goaletto.application.candidates import lifecycle_event

    session.add(lifecycle_event(person, season, "age_applied", at))
    session.add(lifecycle_event(person, season, "player_last_decision", at))
    skills = {name: int(row.skills[name]) for name in SKILL_NAMES}
    session.add(
        Player(
            person_id=person.id,
            club_id=club_id,
            position=row.position,
            alternative_positions=list(row.alternative_positions),
            **skills,
            form=6,
            form_activity_at=at,
            experience=0,
            morale=50,
            status="active",
        )
    )
    session.add(
        PlayerDevelopment(
            person_id=person.id,
            caps={name: int(value) for name, value in row.caps.items()},
            progress=dict.fromkeys(PROGRESS_KEYS, 0),
            policy_version=TRAINING,
        )
    )
    await session.flush()
    from goaletto.application.finances import salary_contract

    if club_id is not None:
        await salary_contract(session, person.id, club_id, "player", at)
    return person.id


async def release_intakes(session: AsyncSession, season_id: UUID, at: datetime) -> None:
    """Unsigned graduates join public supply once when their playing season opens."""
    from goaletto.application.candidates import pool_calendar

    await allocation_lock(session)
    rows = (
        await session.scalars(
            select(AcademyCandidate)
            .where(
                AcademyCandidate.season_id == season_id,
                AcademyCandidate.status == "available",
            )
            .with_for_update()
        )
    ).all()
    if not rows:
        return
    calendar = await pool_calendar(session)
    for row in rows:
        await _materialize(session, row, calendar, None, at)
        row.status = "expired"
    await session.flush()


async def upkeep_for_period(
    session: AsyncSession, club_id: UUID, start: datetime, end: datetime
) -> int:
    """Prorate historical levels; a later upgrade cannot reprice a delayed bill."""
    changes = list(
        await session.scalars(
            select(LedgerEntry)
            .where(
                LedgerEntry.club_id == club_id,
                LedgerEntry.kind == "academy_upgrade",
                LedgerEntry.occurred_at < end,
            )
            .order_by(LedgerEntry.occurred_at, LedgerEntry.sequence)
        )
    )
    resets = await session.scalars(
        select(ClubClaimReset).where(
            ClubClaimReset.club_id == club_id, ClubClaimReset.claimed_at < end
        )
    )
    events = [(r.occurred_at, r.sequence, r.request["details"]["to"]) for r in changes]
    events.extend((r.claimed_at, 0, r.academy_level_after) for r in resets)
    level, cursor, total = 1, start, 0
    for at, _, next_level in sorted(events):
        change = max(start, at)
        total += accrued_wage(
            academy_upkeep(level), int((change - cursor).total_seconds()), CYCLE_SECONDS
        )
        level, cursor = next_level, change
    return total + accrued_wage(
        academy_upkeep(level), int((end - cursor).total_seconds()), CYCLE_SECONDS
    )


async def _youth_variants(session: AsyncSession) -> tuple[str, ...]:
    catalog = load_whole_catalog()
    approved = [
        key
        for key, entry in catalog["variants"].items()
        if entry["bank"] == "players" and 17 <= entry.get("depicted_age", 0) <= 21
    ]
    variants = tuple(
        (
            await session.scalars(
                select(AppearanceVariant.id)
                .join(AppearanceIdentity, AppearanceIdentity.id == AppearanceVariant.identity_id)
                .where(
                    AppearanceIdentity.origin_bank == "players",
                    AppearanceVariant.bank == "players",
                    (AppearanceVariant.stage == "player-youth")
                    | AppearanceVariant.id.in_(approved),
                )
            )
        ).all()
    )
    if not variants:
        raise AppearanceExhausted("No approved youth portrait in the reusable catalog")
    return variants
