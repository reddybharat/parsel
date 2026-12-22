"""User-scoped custom categories stored in user preferences."""

from __future__ import annotations

import re
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Sequence

from fastapi import HTTPException
from sqlalchemy import func, select, text, update

from auth.models import User
from common.database import get_connection, get_readonly_connection
from common.logger import get_logger
from tracker.constants import (
    CATEGORY_NAME_MAX_LENGTH,
    DEFAULT_BUDGET_SHARE,
    MAX_CATEGORY_MONTHLY_LIMIT,
    MAX_CUSTOM_CATEGORIES,
    MAX_DASHBOARD_CATEGORIES,
    NON_BUDGET_CATEGORIES,
    SYSTEM_CATEGORIES,
)
from tracker.models import Transaction

logger = get_logger(__name__)

HISTORY_SCAN_LIMIT = 5000
HISTORY_MIN_SHARE = 0.6
MIN_MERCHANT_TOKEN_LENGTH = 3

_MERCHANT_NOISE_TOKENS = frozenset(
    {
        "UPI", "DR", "CR", "IMPS", "NEFT", "RTGS", "P2A", "P2M", "TRANSFER",
        "PAYMENT", "TO", "FROM", "BY", "CREDIT", "DEBIT", "PAY", "COLLECT",
        "REQUEST",
        "YESB", "HDFC", "ICIC", "SBIN", "UTIB", "KKBK", "IDFB",
        "YBL", "IBL", "AXL", "APL", "SLC", "OKAXIS", "OKSBI", "OKICICI",
        "OKHDFCBANK", "ICICI", "AXISBANK", "IDFCBANK", "IDFCFIRST",
    }
)
_NON_ALNUM = re.compile(r"[^A-Z0-9]+")


@dataclass(frozen=True)
class CategoryInfo:
    name: str
    is_system: bool
    monthly_limit: float | None = None
    budgetable: bool = True
    default_budget_share: float | None = None
    on_dashboard: bool = False


def normalize_category_name(raw: str) -> str:
    return " ".join(str(raw).split()).strip()


def category_key(name: str) -> str:
    return normalize_category_name(name).casefold()


def validate_category_name(raw: object) -> str:
    if raw is None or (isinstance(raw, str) and not str(raw).strip()):
        raise ValueError("Please enter a category name.")
    name = normalize_category_name(str(raw))
    if not name:
        raise ValueError("Please enter a category name.")
    if len(name) > CATEGORY_NAME_MAX_LENGTH:
        raise ValueError(
            f"Category name must be at most {CATEGORY_NAME_MAX_LENGTH} characters."
        )
    return name


def _system_key_map() -> dict[str, str]:
    return {category_key(name): name for name in SYSTEM_CATEGORIES}


def _custom_categories_from_preferences(
    preferences: dict[str, Any] | None,
) -> list[str]:
    raw_categories = (
        preferences.get("custom_categories", [])
        if isinstance(preferences, dict)
        else []
    )
    if not isinstance(raw_categories, list):
        return []

    system_keys = set(_system_key_map())
    categories: list[str] = []
    seen: set[str] = set()
    for raw in raw_categories:
        try:
            name = validate_category_name(raw)
        except ValueError:
            continue
        key = category_key(name)
        if key in system_keys or key in seen:
            continue
        seen.add(key)
        categories.append(name)
        if len(categories) == MAX_CUSTOM_CATEGORIES:
            break
    return categories


def _limits_from_preferences(preferences: dict[str, Any] | None) -> dict[str, float]:
    """casefold category key -> monthly limit, skipping malformed entries."""
    raw_limits = (
        preferences.get("category_limits", {}) if isinstance(preferences, dict) else {}
    )
    if not isinstance(raw_limits, dict):
        return {}
    limits: dict[str, float] = {}
    for name, value in raw_limits.items():
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0:
            limits[category_key(str(name))] = float(value)
    return limits


def _dashboard_from_preferences(preferences: dict[str, Any] | None) -> list[str]:
    """Category keys picked for the dashboard budget cards, skipping malformed entries.

    Older accounts may hold more picks than the cap; they keep the first ones in saved order.
    """
    raw = preferences.get("dashboard_categories", []) if isinstance(preferences, dict) else []
    if not isinstance(raw, list):
        return []
    keys = dict.fromkeys(category_key(name) for name in raw if isinstance(name, str))
    return list(keys)[:MAX_DASHBOARD_CATEGORIES]


def _is_budgetable(name: str) -> bool:
    return name not in NON_BUDGET_CATEGORIES


def _category_infos(preferences: dict[str, Any] | None) -> list[CategoryInfo]:
    system_keys = set(_system_key_map())
    names = [*SYSTEM_CATEGORIES, *_custom_categories_from_preferences(preferences)]
    limits = _limits_from_preferences(preferences)
    picks = set(_dashboard_from_preferences(preferences))
    items = [
        CategoryInfo(
            name=name,
            is_system=(category_key(name) in system_keys),
            monthly_limit=limits.get(category_key(name)),
            budgetable=_is_budgetable(name),
            default_budget_share=DEFAULT_BUDGET_SHARE.get(name),
            on_dashboard=category_key(name) in picks,
        )
        for name in names
    ]
    items.sort(key=lambda item: (not item.is_system, item.name.casefold()))
    return items


async def _load_custom_categories(user_id: uuid.UUID) -> list[str]:
    async with get_readonly_connection() as session:
        preferences = (
            await session.execute(
                select(User.preferences).where(User.id == user_id)
            )
        ).scalar_one_or_none()
    return _custom_categories_from_preferences(preferences)


async def known_category_map(user_id: uuid.UUID) -> dict[str, str]:
    """Return casefold key → canonical display name for one user."""
    mapping = _system_key_map()
    for name in await _load_custom_categories(user_id):
        key = category_key(name)
        if key not in mapping:
            mapping[key] = name
    return mapping


async def list_categories(user_id: uuid.UUID) -> list[CategoryInfo]:
    async with get_readonly_connection() as session:
        preferences = (
            await session.execute(
                select(User.preferences).where(User.id == user_id)
            )
        ).scalar_one_or_none()
    return _category_infos(preferences)


async def find_canonical_name(user_id: uuid.UUID, raw: str) -> str | None:
    name = validate_category_name(raw)
    known = await known_category_map(user_id)
    return known.get(category_key(name))


async def register_category_names(
    user_id: uuid.UUID,
    raw_names: list[str],
) -> list[CategoryInfo]:
    """Atomically register names in one user's preferences."""
    names: list[str] = []
    seen: set[str] = set()
    for raw in raw_names:
        name = validate_category_name(raw)
        key = category_key(name)
        if key not in seen:
            names.append(name)
            seen.add(key)

    if not names:
        return []

    async with get_connection() as session:
        user = (
            await session.execute(
                select(User).where(User.id == user_id).with_for_update()
            )
        ).scalar_one_or_none()
        if user is None:
            raise ValueError("Account not found.")

        custom_categories = _custom_categories_from_preferences(user.preferences)
        known = _system_key_map()
        known.update({category_key(name): name for name in custom_categories})
        changed = False

        for name in names:
            key = category_key(name)
            if key in known:
                continue
            if len(custom_categories) >= MAX_CUSTOM_CATEGORIES:
                raise ValueError(
                    f"You can create up to {MAX_CUSTOM_CATEGORIES} custom categories."
                )
            custom_categories.append(name)
            known[key] = name
            changed = True

        preferences = dict(user.preferences or {})
        if changed:
            preferences["custom_categories"] = custom_categories
            user.preferences = preferences
            user.updated_at = datetime.now(timezone.utc)
            user.version_no = int(user.version_no or 0) + 1

    # Existing names come back with their saved limit and dashboard pick, not bare defaults.
    by_key = {category_key(info.name): info for info in _category_infos(preferences)}
    return [by_key[category_key(name)] for name in names]


async def resolve_category_name(
    user_id: uuid.UUID,
    raw: str,
    *,
    allow_new: bool = True,
) -> str:
    """
    Return the canonical category string to store on a transaction.
    Case-insensitive match against system + the user's custom category names.
    When allow_new is True, unknown names are registered in user preferences.
    """
    name = validate_category_name(raw)
    canonical = await find_canonical_name(user_id, name)
    if canonical is not None:
        return canonical
    if allow_new:
        registered = await register_category_names(user_id, [name])
        return registered[0].name
    raise ValueError(
        f'Unknown category "{name}". Create it from the dropdown or confirm import '
        "to add new categories."
    )


async def register_category_name(
    user_id: uuid.UUID,
    raw_name: str,
) -> CategoryInfo:
    return (await register_category_names(user_id, [raw_name]))[0]


async def rename_category(
    user_id: uuid.UUID,
    old_raw: str,
    new_raw: str,
) -> CategoryInfo:
    old_name = validate_category_name(old_raw)
    new_name = validate_category_name(new_raw)
    old_key = category_key(old_name)
    new_key = category_key(new_name)
    system_keys = _system_key_map()

    if old_key in system_keys:
        raise HTTPException(
            status_code=400,
            detail="System categories cannot be renamed.",
        )

    if new_key in system_keys:
        raise HTTPException(
            status_code=409,
            detail=f'A category named "{system_keys[new_key]}" already exists.',
        )

    display_new = new_name
    async with get_connection() as session:
        user = (
            await session.execute(
                select(User).where(User.id == user_id).with_for_update()
            )
        ).scalar_one_or_none()
        if user is None:
            raise HTTPException(status_code=404, detail="Category not found")

        custom_categories = _custom_categories_from_preferences(user.preferences)
        custom_by_key = {
            category_key(category): category for category in custom_categories
        }
        if old_key not in custom_by_key:
            raise HTTPException(status_code=404, detail="Category not found")
        if new_key != old_key and new_key in custom_by_key:
            raise HTTPException(
                status_code=409,
                detail=f'A category named "{custom_by_key[new_key]}" already exists.',
            )

        custom_categories = [
            display_new if category_key(category) == old_key else category
            for category in custom_categories
        ]
        preferences = dict(user.preferences or {})
        preferences["custom_categories"] = custom_categories
        moved_limit = _limits_from_preferences(preferences).get(old_key)
        limits = _without_limit(preferences, old_key)
        if moved_limit is not None:
            limits[display_new] = moved_limit
        preferences["category_limits"] = limits
        picks = _dashboard_from_preferences(preferences)
        moved_pick = old_key in picks
        preferences["dashboard_categories"] = [
            new_key if pick == old_key else pick for pick in picks
        ]
        user.preferences = preferences
        user.updated_at = datetime.now(timezone.utc)
        user.version_no = int(user.version_no or 0) + 1

        await session.execute(
            update(Transaction)
            .where(
                Transaction.user_id == user_id,
                func.lower(Transaction.category) == old_key,
            )
            .values(
                category=display_new,
                updated_at=func.now(),
                version_no=Transaction.version_no + 1,
            )
        )

    return CategoryInfo(
        name=display_new,
        is_system=False,
        monthly_limit=moved_limit,
        on_dashboard=moved_pick,
    )


async def delete_category(user_id: uuid.UUID, raw_name: str) -> None:
    """Delete an unused custom category from one user's preferences."""
    name = validate_category_name(raw_name)
    key = category_key(name)
    if key in _system_key_map():
        raise HTTPException(
            status_code=400,
            detail="System categories cannot be deleted.",
        )

    async with get_connection() as session:
        user = (
            await session.execute(
                select(User).where(User.id == user_id).with_for_update()
            )
        ).scalar_one_or_none()
        if user is None:
            raise HTTPException(status_code=404, detail="Category not found")

        custom_categories = _custom_categories_from_preferences(user.preferences)
        if key not in {category_key(category) for category in custom_categories}:
            raise HTTPException(status_code=404, detail="Category not found")

        usage = int(
            (
                await session.execute(
                    select(func.count())
                    .select_from(Transaction)
                    .where(
                        Transaction.user_id == user_id,
                        func.lower(Transaction.category) == key,
                    )
                )
            ).scalar_one()
        )
        if usage > 0:
            raise HTTPException(
                status_code=409,
                detail=(
                    f'Category "{name}" is used by {usage} '
                    f'{"transaction" if usage == 1 else "transactions"}. '
                    "Reassign or delete them first."
                ),
            )

        preferences = dict(user.preferences or {})
        preferences["custom_categories"] = [
            category
            for category in custom_categories
            if category_key(category) != key
        ]
        preferences["category_limits"] = _without_limit(preferences, key)
        preferences["dashboard_categories"] = [
            pick for pick in _dashboard_from_preferences(preferences) if pick != key
        ]
        user.preferences = preferences
        user.updated_at = datetime.now(timezone.utc)
        user.version_no = int(user.version_no or 0) + 1


def _without_limit(preferences: dict[str, Any], key: str) -> dict[str, Any]:
    raw = preferences.get("category_limits")
    if not isinstance(raw, dict):
        return {}
    return {name: value for name, value in raw.items() if category_key(str(name)) != key}


async def set_category_limits(
    user_id: uuid.UUID,
    limits: dict[str, float | None],
    dashboard: list[str] | None = None,
) -> list[CategoryInfo]:
    """Set or clear (None) monthly limits and optionally replace the dashboard picks.

    All or nothing: any invalid entry raises ValueError and nothing is written.
    dashboard=None keeps the current picks; picks without a limit are dropped.
    """
    async with get_connection() as session:
        user = (
            await session.execute(
                select(User).where(User.id == user_id).with_for_update()
            )
        ).scalar_one_or_none()
        if user is None:
            raise ValueError("Account not found.")

        known = _system_key_map()
        known.update(
            {category_key(c): c for c in _custom_categories_from_preferences(user.preferences)}
        )
        preferences = dict(user.preferences or {})
        new_limits = _limits_from_preferences(preferences)

        for raw_name, limit in limits.items():
            key = category_key(validate_category_name(raw_name))
            canonical = known.get(key)
            if canonical is None:
                raise ValueError(f'Unknown category "{raw_name}".')
            if limit is None:
                new_limits.pop(key, None)
                continue
            if not _is_budgetable(canonical):
                raise ValueError(f'"{canonical}" cannot have a monthly limit.')
            if not 0 < limit <= MAX_CATEGORY_MONTHLY_LIMIT:
                raise ValueError(
                    f"Monthly limit must be above 0 and at most {MAX_CATEGORY_MONTHLY_LIMIT:,}."
                )
            new_limits[key] = limit

        if dashboard is None:
            picks = _dashboard_from_preferences(preferences)
        else:
            picks = list(dict.fromkeys(category_key(name) for name in dashboard))
            if len(picks) > MAX_DASHBOARD_CATEGORIES:
                raise ValueError(
                    f"You can pick up to {MAX_DASHBOARD_CATEGORIES} categories for the dashboard."
                )
            for pick in picks:
                if pick not in known:
                    raise ValueError(f'Unknown category "{pick}".')
                if pick not in new_limits:
                    raise ValueError(
                        f'Set a monthly limit for "{known[pick]}" before showing it on the dashboard.'
                    )

        preferences["category_limits"] = {
            known[key]: value for key, value in new_limits.items() if key in known
        }
        preferences["dashboard_categories"] = [pick for pick in picks if pick in new_limits]
        user.preferences = preferences
        user.updated_at = datetime.now(timezone.utc)
        user.version_no = int(user.version_no or 0) + 1

    return _category_infos(preferences)


async def set_category_limit(
    user_id: uuid.UUID,
    raw_name: str,
    limit: float | None,
) -> CategoryInfo:
    """Set or clear (None) the monthly limit of a system or custom category."""
    infos = await set_category_limits(user_id, {raw_name: limit})
    key = category_key(raw_name)
    return next(info for info in infos if category_key(info.name) == key)


async def list_missing_category_names(
    user_id: uuid.UUID,
    names: list[str],
) -> list[str]:
    """Return unique names not yet known to one user."""
    known = await known_category_map(user_id)
    missing: list[str] = []
    seen: set[str] = set()
    for raw in names:
        try:
            name = validate_category_name(raw)
        except ValueError:
            continue
        key = category_key(name)
        if key in seen:
            continue
        seen.add(key)
        if key not in known:
            missing.append(name)
    return missing


def merchant_key(description: str) -> str:
    """Reduce a raw bank description to its merchant tokens ("" when nothing is left)."""
    tokens: list[str] = []
    for token in _NON_ALNUM.split((description or "").upper()):
        if (
            len(token) < MIN_MERCHANT_TOKEN_LENGTH
            or any(ch.isdigit() for ch in token)
            or token in _MERCHANT_NOISE_TOKENS
            or token in tokens
        ):
            continue
        tokens.append(token)
    return " ".join(tokens)


async def _load_history(user_id: uuid.UUID) -> list[tuple[str, str]]:
    """Recent (description, category) pairs from the user's ledger."""
    # shortcut: scans last HISTORY_SCAN_LIMIT txns in Python on every statement preview; add a stored, indexed merchant_key column if ledgers get large.
    async with get_readonly_connection() as session:
        rows = await session.execute(
            text(
                "SELECT description, category FROM transactions "
                "WHERE user_id = :user_id AND description IS NOT NULL "
                "ORDER BY transaction_date DESC LIMIT :limit"
            ),
            {"user_id": user_id, "limit": HISTORY_SCAN_LIMIT},
        )
        return [(row[0], row[1]) for row in rows]


def _history_by_merchant(
    history: Sequence[tuple[str, str]], known: dict[str, str]
) -> dict[str, str]:
    """merchant key -> category, only where one category has >= HISTORY_MIN_SHARE of that merchant's rows."""
    counts: dict[str, Counter[str]] = {}
    for description, category in history:
        key = merchant_key(description)
        canonical = known.get(category_key(category))
        if key and canonical:
            counts.setdefault(key, Counter())[canonical] += 1
    decided: dict[str, str] = {}
    for key, counter in counts.items():
        category, top = counter.most_common(1)[0]
        if top / sum(counter.values()) >= HISTORY_MIN_SHARE:
            decided[key] = category
    return decided


async def suggest_categories(
    user_id: uuid.UUID,
    rows: Sequence[Any],
    known: dict[str, str],
) -> dict[int, str]:
    """Suggest categories for statement rows with a blank category, keyed by source_row.

    Exact merchant-key match against the user's own ledger. Never raises: a failed
    lookup just means no suggestions.
    """
    blank = [row for row in rows if not getattr(row, "category", "") and merchant_key(row.description)]
    if not blank:
        return {}
    try:
        history = await _load_history(user_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("category history lookup failed for user %s: %s", user_id, exc)
        return {}
    decided = _history_by_merchant(history, known)
    return {
        row.source_row: decided[key]
        for row in blank
        if (key := merchant_key(row.description)) in decided
    }
