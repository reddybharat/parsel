"""User registration and authentication."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from auth.models import User
from auth.schemas import validate_password_strength
from auth.security import hash_password, verify_password
from common.database import get_connection, get_readonly_connection

_DEFAULT_PREFERENCES: dict[str, Any] = {
    "theme": "light",
    "custom_categories": [],
}
_UNSET = object()


class EmailAlreadyRegisteredError(Exception):
    pass


class UsernameAlreadyTakenError(Exception):
    pass


class InvalidCredentialsError(Exception):
    pass


class AccountInactiveError(Exception):
    pass


class AccountNotFoundError(Exception):
    pass


def _integrity_conflict(exc: IntegrityError) -> Exception:
    detail = str(getattr(exc, "orig", exc)).lower()
    if "username" in detail:
        return UsernameAlreadyTakenError("Username is already taken.")
    if "email" in detail:
        return EmailAlreadyRegisteredError("Email is already registered.")
    return EmailAlreadyRegisteredError("Account already exists.")


def _merge_preferences(
    existing: dict[str, Any] | None,
    patch: dict[str, Any] | None,
) -> dict[str, Any]:
    merged = dict(_DEFAULT_PREFERENCES)
    if isinstance(existing, dict):
        merged.update(existing)
    if isinstance(patch, dict):
        merged.update(patch)
    return merged


async def register_user(username: str, email: str, password: str) -> User:
    normalized_username = username.strip().lower()
    normalized_email = email.strip().lower()
    user = User(
        username=normalized_username,
        email=normalized_email,
        password_hash=hash_password(password),
        preferences=dict(_DEFAULT_PREFERENCES),
    )
    try:
        async with get_connection() as session:
            existing = await session.execute(
                select(User).where(
                    or_(
                        User.username == normalized_username,
                        User.email == normalized_email,
                    )
                )
            )
            conflict = existing.scalar_one_or_none()
            if conflict is not None:
                if conflict.username == normalized_username:
                    raise UsernameAlreadyTakenError("Username is already taken.")
                raise EmailAlreadyRegisteredError("Email is already registered.")

            session.add(user)
            await session.flush()
            await session.refresh(user)
            return user
    except IntegrityError as exc:
        raise _integrity_conflict(exc) from exc


async def _find_by_login(session: AsyncSession, login: str) -> User | None:
    """Look up by username or email (case-insensitive)."""
    normalized = login.strip().lower()
    result = await session.execute(
        select(User).where(or_(User.username == normalized, User.email == normalized))
    )
    return result.scalar_one_or_none()


def _set_password(user: User, new_password: str) -> None:
    """Also signs out every session issued before now (see auth.deps)."""
    user.password_hash = hash_password(new_password)
    user.password_changed_at = datetime.now(timezone.utc)
    user.updated_at = datetime.now(timezone.utc)
    user.version_no = int(user.version_no or 0) + 1


async def authenticate_user(login: str, password: str) -> User:
    """Authenticate by username or email (case-insensitive) plus password."""
    async with get_connection() as session:
        user = await _find_by_login(session, login)
        if user is None or not verify_password(password, user.password_hash):
            raise InvalidCredentialsError("Invalid username/email or password.")
        if not user.is_active:
            raise AccountInactiveError("Account is disabled.")
        user.last_login_at = func.now()
        await session.flush()
        await session.refresh(user)
        return user


async def get_user_by_id(user_id: uuid.UUID) -> User | None:
    async with get_readonly_connection() as session:
        result = await session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()


async def change_password(
    user_id: uuid.UUID,
    *,
    current_password: str,
    new_password: str,
) -> User:
    async with get_connection() as session:
        result = await session.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise AccountInactiveError("Account not found.")
        if not user.is_active:
            raise AccountInactiveError("Account is disabled.")
        if not verify_password(current_password, user.password_hash):
            raise InvalidCredentialsError("Current password is incorrect.")

        _set_password(user, new_password)
        await session.flush()
        await session.refresh(user)
        return user


async def reset_password(login: str, new_password: str) -> User:
    """Set a password without the current one. Only for the local reset script; never expose over HTTP."""
    validate_password_strength(new_password)
    async with get_connection() as session:
        user = await _find_by_login(session, login)
        if user is None:
            raise AccountNotFoundError("No account with that username or email.")
        if not user.is_active:
            raise AccountInactiveError("Account is disabled.")
        _set_password(user, new_password)
        await session.flush()
        await session.refresh(user)
        return user


async def update_me(
    user_id: uuid.UUID,
    *,
    username: str | None = None,
    first_name: Any = _UNSET,
    last_name: Any = _UNSET,
    preferences: dict[str, Any] | None = None,
) -> User:
    """Update profile fields. Names use _UNSET to mean leave unchanged."""
    try:
        async with get_connection() as session:
            result = await session.execute(select(User).where(User.id == user_id))
            user = result.scalar_one_or_none()
            if user is None:
                raise AccountInactiveError("Account not found.")

            if username is not None and username != user.username:
                taken = await session.execute(
                    select(User).where(
                        User.username == username,
                        User.id != user_id,
                    )
                )
                if taken.scalar_one_or_none() is not None:
                    raise UsernameAlreadyTakenError("Username is already taken.")
                user.username = username

            if first_name is not _UNSET:
                user.first_name = first_name
            if last_name is not _UNSET:
                user.last_name = last_name
            if preferences is not None:
                user.preferences = _merge_preferences(user.preferences, preferences)

            user.updated_at = datetime.now(timezone.utc)
            user.version_no = int(user.version_no or 0) + 1
            await session.flush()
            await session.refresh(user)
            return user
    except IntegrityError as exc:
        raise _integrity_conflict(exc) from exc
