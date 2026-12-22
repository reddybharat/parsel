"""Category validation and API behaviour (DB mocked)."""

from datetime import date
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
import pytest

import os

os.environ.setdefault("JWT_SECRET", "test-secret-key-for-pytest-only!!")

from auth.deps import get_current_user
from auth.models import User
from auth.security import create_access_token
from common.database import get_connection
from main import app
from tracker.category_service import (
    CategoryInfo,
    category_key,
    delete_category,
    list_categories,
    normalize_category_name,
    register_category_name,
    rename_category,
    set_category_limit,
    set_category_limits,
    validate_category_name,
)
from tracker.schemas import ImportPreviewResponse, TransactionCreate

client = TestClient(app)

ALICE_ID = uuid.UUID("11111111-1111-1111-1111-111111111111")


def _user() -> User:
    return User(
        id=ALICE_ID,
        username="alice",
        email="alice@example.com",
        password_hash="x",
        first_name=None,
        last_name=None,
        preferences={"theme": "light"},
        is_active=True,
        version_no=0,
    )


def _auth_headers() -> dict[str, str]:
    user = _user()
    token = create_access_token(
        user_id=user.id,
        email=user.email,
        username=user.username,
    )

    async def override_current_user():
        return user

    app.dependency_overrides[get_current_user] = override_current_user
    return {"Authorization": f"Bearer {token}"}


def test_normalize_and_casefold_merge():
    assert normalize_category_name("  Pet   Care ") == "Pet Care"
    assert category_key("Dining") == category_key("dining")
    assert category_key("Other Income") == "other income"


def test_validate_category_name_rejects_empty_and_long():
    try:
        validate_category_name("   ")
        assert False, "expected ValueError"
    except ValueError as exc:
        assert "category name" in str(exc).lower()

    try:
        validate_category_name("x" * 41)
        assert False, "expected ValueError"
    except ValueError as exc:
        assert "40" in str(exc)


def test_transaction_create_accepts_any_nonempty_category_string():
    tx = TransactionCreate(
        amount=10,
        category="  Pet Care ",
        bank="SBI",
        transaction_date=date.today(),
    )
    assert tx.category == "Pet Care"


def test_create_category_endpoint_validates_without_table():
    headers = _auth_headers()
    with patch(
        "tracker.router.categories.register_category_name",
        new=AsyncMock(return_value=CategoryInfo(name="Pet Care", is_system=False)),
    ) as register:
        response = client.post("/categories", json={"name": "Pet Care"}, headers=headers)
    assert response.status_code == 201
    register.assert_awaited_once_with(ALICE_ID, "Pet Care")
    body = response.json()
    assert body["name"] == "Pet Care"
    assert body["is_system"] is False
    assert "id" not in body


def test_rename_category_endpoint():
    headers = _auth_headers()
    with patch(
        "tracker.router.categories.rename_category",
        new=AsyncMock(return_value=CategoryInfo(name="Pets", is_system=False)),
    ) as rename:
        response = client.patch(
            "/categories",
            json={"old_name": "Pet Care", "new_name": "Pets"},
            headers=headers,
        )
    assert response.status_code == 200
    assert response.json()["name"] == "Pets"
    rename.assert_awaited_once_with(ALICE_ID, "Pet Care", "Pets")


def test_delete_category_endpoint():
    headers = _auth_headers()
    with patch(
        "tracker.router.categories.delete_category",
        new=AsyncMock(return_value=None),
    ) as delete:
        response = client.delete(
            "/categories",
            params={"name": "Pet Care"},
            headers=headers,
        )
    assert response.status_code == 204
    delete.assert_awaited_once_with(ALICE_ID, "Pet Care")


@pytest.mark.anyio
async def test_custom_category_limit_is_enforced():
    user = _user()
    user.preferences = {
        "theme": "light",
        "custom_categories": [f"Custom {index}" for index in range(10)],
    }
    session = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = user
    session.execute.return_value = result

    with patch("tracker.category_service.get_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        with pytest.raises(ValueError, match="up to 10"):
            await register_category_name(ALICE_ID, "One Too Many")


@pytest.mark.anyio
async def test_category_in_use_cannot_be_deleted():
    user = _user()
    user.preferences = {
        "theme": "light",
        "custom_categories": ["Pet Care"],
    }
    user_result = MagicMock()
    user_result.scalar_one_or_none.return_value = user
    usage_result = MagicMock()
    usage_result.scalar_one.return_value = 1
    session = AsyncMock()
    session.execute.side_effect = [user_result, usage_result]

    with patch("tracker.category_service.get_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        with pytest.raises(HTTPException) as exc_info:
            await delete_category(ALICE_ID, "Pet Care")

    assert exc_info.value.status_code == 409
    assert "1 transaction" in str(exc_info.value.detail)
    assert user.preferences["custom_categories"] == ["Pet Care"]


def test_import_preview_reports_new_categories():
    headers = _auth_headers()
    csv_bytes = (
        b"transaction_date,category,amount,is_debit\n"
        b"2026-03-01,Pet Care,100,true\n"
        b"2026-03-02,Grocery,50,true\n"
    )

    with patch(
        "tracker.router.transactions.preview_transactions_import",
        new=AsyncMock(
            return_value=ImportPreviewResponse(
                rows=[],
                file_errors=[],
                valid_row_count=2,
                new_categories=["Pet Care"],
                errors=[],
            )
        ),
    ):
        response = client.post(
            "/transactions/import/preview",
            headers=headers,
            data={"bank": "SBI"},
            files={"file": ("rows.csv", csv_bytes, "text/csv")},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["valid_row_count"] == 2
    assert body["new_categories"] == ["Pet Care"]


def _limit_session(user: User, *extra_results):
    user_result = MagicMock()
    user_result.scalar_one_or_none.return_value = user
    session = AsyncMock()
    session.execute.side_effect = [user_result, *extra_results]
    return session


async def _set_limit(user: User, name: str, limit):
    session = _limit_session(user)
    with patch("tracker.category_service.get_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        return await set_category_limit(ALICE_ID, name, limit)


@pytest.mark.anyio
async def test_set_category_limit_stores_under_canonical_name_and_clears():
    user = _user()
    info = await _set_limit(user, "dining", 5000)
    assert info == CategoryInfo(
        name="Dining",
        is_system=True,
        monthly_limit=5000,
        default_budget_share=0.05,
    )
    assert user.preferences["category_limits"] == {"Dining": 5000}
    assert user.preferences["theme"] == "light"

    info = await _set_limit(user, "Dining", None)
    assert info.monthly_limit is None
    assert user.preferences["category_limits"] == {}


@pytest.mark.anyio
@pytest.mark.parametrize("bad", [0, -1, 10_000_001])
async def test_set_category_limit_rejects_out_of_range(bad):
    with pytest.raises(ValueError, match="Monthly limit"):
        await _set_limit(_user(), "Dining", bad)


@pytest.mark.anyio
async def test_set_category_limit_rejects_unknown_category():
    with pytest.raises(ValueError, match="Unknown category"):
        await _set_limit(_user(), "Nope", 100)


@pytest.mark.anyio
async def test_rename_category_moves_limit():
    user = _user()
    user.preferences = {
        "custom_categories": ["Pet Care"],
        "category_limits": {"Pet Care": 700, "Dining": 100},
    }
    session = _limit_session(user, MagicMock())
    with patch("tracker.category_service.get_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        info = await rename_category(ALICE_ID, "Pet Care", "Pets")
    assert info.monthly_limit == 700
    assert user.preferences["category_limits"] == {"Dining": 100, "Pets": 700}


@pytest.mark.anyio
async def test_delete_category_drops_limit():
    user = _user()
    user.preferences = {
        "custom_categories": ["Pet Care"],
        "category_limits": {"Pet Care": 700, "Dining": 100},
    }
    usage_result = MagicMock()
    usage_result.scalar_one.return_value = 0
    session = _limit_session(user, usage_result)
    with patch("tracker.category_service.get_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        await delete_category(ALICE_ID, "Pet Care")
    assert user.preferences["category_limits"] == {"Dining": 100}


@pytest.mark.anyio
async def test_list_categories_includes_limits_and_ignores_malformed():
    prefs_result = MagicMock()
    prefs_result.scalar_one_or_none.return_value = {
        "custom_categories": ["Pet Care"],
        "category_limits": {"dining": 500, "Pet Care": "x", "Rent": True, "Gifts": -5},
    }
    session = AsyncMock()
    session.execute.return_value = prefs_result
    with patch("tracker.category_service.get_readonly_connection") as connection:
        connection.return_value.__aenter__.return_value = session
        rows = await list_categories(ALICE_ID)
    limits = {row.name: row.monthly_limit for row in rows}
    assert limits["Dining"] == 500
    assert limits["Pet Care"] is None
    assert limits["Rent"] is None
    assert limits["Gifts"] is None


def test_put_category_limit_endpoint():
    headers = _auth_headers()
    with patch(
        "tracker.router.categories.set_category_limit",
        new=AsyncMock(
            return_value=CategoryInfo(name="Pet Care", is_system=False, monthly_limit=900)
        ),
    ) as setter:
        response = client.put(
            "/categories/Pet%20Care/limit",
            json={"monthly_limit": 900},
            headers=headers,
        )
    assert response.status_code == 200
    assert response.json() == {
        "name": "Pet Care",
        "is_system": False,
        "monthly_limit": 900,
        "budgetable": True,
        "default_budget_share": None,
        "on_dashboard": False,
    }
    setter.assert_awaited_once_with(ALICE_ID, "Pet Care", 900)


def test_put_category_limit_endpoint_maps_value_error_to_400():
    headers = _auth_headers()
    with patch(
        "tracker.router.categories.set_category_limit",
        new=AsyncMock(side_effect=ValueError("Unknown category")),
    ):
        response = client.put(
            "/categories/Nope/limit", json={"monthly_limit": 1}, headers=headers
        )
    assert response.status_code == 400


@pytest.fixture
async def real_user():
    """Alice as a real row in the throwaway SQLite DB; yields a setter for her preferences."""
    async with get_connection() as session:
        session.add(_user())

    async def set_preferences(preferences: dict) -> None:
        async with get_connection() as session:
            await session.execute(
                update(User).where(User.id == ALICE_ID).values(preferences=preferences)
            )

    yield set_preferences
    async with get_connection() as session:
        await session.execute(delete(User).where(User.id == ALICE_ID))


async def _by_name() -> dict[str, CategoryInfo]:
    return {row.name: row for row in await list_categories(ALICE_ID)}


@pytest.mark.anyio
async def test_list_categories_flags_budgetable_and_default_share(real_user):
    await real_user({"custom_categories": ["Pet Care"]})
    rows = await _by_name()
    assert rows["Income"].budgetable is False
    assert rows["Self Transfer"].budgetable is False
    assert rows["Pet Care"].budgetable is True
    assert rows["Grocery"].budgetable is True
    assert rows["Grocery"].default_budget_share == 0.10
    assert rows["EMI"].default_budget_share is None
    assert rows["Pet Care"].default_budget_share is None


@pytest.mark.anyio
async def test_set_category_limits_writes_all_and_null_clears(real_user):
    await real_user({"custom_categories": ["Pet Care"], "category_limits": {"Gifts": 50}})
    rows = await set_category_limits(
        ALICE_ID, {"dining": 5000, "Pet Care": 700, "Gifts": None}
    )
    limits = {row.name: row.monthly_limit for row in rows if row.monthly_limit}
    assert limits == {"Dining": 5000, "Pet Care": 700}
    assert {r.name: r.monthly_limit for r in await list_categories(ALICE_ID)}["Gifts"] is None


@pytest.mark.anyio
@pytest.mark.parametrize(
    "bad",
    [{"Nope": 1}, {"Dining": 0}, {"Dining": 10_000_001}, {"Income": 100}],
)
async def test_set_category_limits_rejects_invalid_entry_and_writes_nothing(real_user, bad):
    await real_user({"category_limits": {"Gifts": 50}})
    with pytest.raises(ValueError):
        await set_category_limits(ALICE_ID, {"Grocery": 300, **bad})
    rows = await _by_name()
    assert rows["Grocery"].monthly_limit is None
    assert rows["Gifts"].monthly_limit == 50


@pytest.mark.anyio
async def test_set_category_limit_single_delegates_and_returns_full_info(real_user):
    await real_user({})
    info = await set_category_limit(ALICE_ID, "income", None)
    assert info.budgetable is False
    with pytest.raises(ValueError, match="cannot have"):
        await set_category_limit(ALICE_ID, "income", 10)


BUDGETABLE_NAMES = ["Dining", "EMI", "Entertainment", "Gifts", "Grocery", "Health", "Housing", "Misc", "Personal"]


@pytest.mark.anyio
async def test_dashboard_picks_saved_and_flagged(real_user):
    await real_user({})
    names = BUDGETABLE_NAMES[:4]
    rows = await set_category_limits(ALICE_ID, {n: 100 for n in BUDGETABLE_NAMES}, names)
    assert {r.name for r in rows if r.on_dashboard} == set(names)
    assert {r.name for r in await list_categories(ALICE_ID) if r.on_dashboard} == set(names)


@pytest.mark.anyio
async def test_dashboard_five_picks_rejected_and_nothing_written(real_user):
    await real_user({})
    with pytest.raises(ValueError, match="up to 4"):
        await set_category_limits(
            ALICE_ID, {n: 100 for n in BUDGETABLE_NAMES}, BUDGETABLE_NAMES[:5]
        )
    assert all(r.monthly_limit is None and not r.on_dashboard for r in await list_categories(ALICE_ID))


@pytest.mark.anyio
async def test_dashboard_old_eight_picks_read_and_resave_as_first_four(real_user):
    saved = ["housing", "dining", "misc", "emi", "gifts", "grocery", "health", "personal"]
    await real_user({
        "category_limits": {n: 100 for n in BUDGETABLE_NAMES},
        "dashboard_categories": saved,
    })
    assert {r.name for r in await list_categories(ALICE_ID) if r.on_dashboard} == {
        "Housing", "Dining", "Misc", "EMI"
    }
    await set_category_limits(ALICE_ID, {"Gifts": 50}, None)
    async with get_connection() as session:
        preferences = (await session.execute(select(User.preferences).where(User.id == ALICE_ID))).scalar_one()
    assert preferences["dashboard_categories"] == saved[:4]
    assert preferences["category_limits"]["Gifts"] == 50


@pytest.mark.anyio
@pytest.mark.parametrize("pick", ["Grocery", "Income", "Nope"])
async def test_dashboard_pick_needs_known_budgeted_category(real_user, pick):
    await real_user({})
    with pytest.raises(ValueError):
        await set_category_limits(ALICE_ID, {"Dining": 100}, ["Dining", pick])
    assert (await _by_name())["Dining"].monthly_limit is None


@pytest.mark.anyio
async def test_dashboard_none_keeps_picks_and_clearing_limit_drops_pick(real_user):
    await real_user({})
    await set_category_limits(ALICE_ID, {"Dining": 100, "Grocery": 200}, ["Dining", "Grocery"])
    rows = await set_category_limits(ALICE_ID, {"Gifts": 10}, None)
    assert {r.name for r in rows if r.on_dashboard} == {"Dining", "Grocery"}
    rows = await set_category_limits(ALICE_ID, {"Dining": None}, None)
    assert {r.name for r in rows if r.on_dashboard} == {"Grocery"}
    rows = await set_category_limits(ALICE_ID, {}, [])
    assert not any(r.on_dashboard for r in rows)


@pytest.mark.anyio
async def test_rename_keeps_and_delete_removes_dashboard_pick(real_user):
    await real_user({"custom_categories": ["Pet Care"]})
    await set_category_limits(ALICE_ID, {"Pet Care": 700}, ["Pet Care"])
    info = await rename_category(ALICE_ID, "Pet Care", "Pets")
    assert info.on_dashboard is True
    rows = await _by_name()
    assert rows["Pets"].on_dashboard is True and rows["Pets"].monthly_limit == 700
    await delete_category(ALICE_ID, "Pets")
    async with get_connection() as session:
        preferences = (await session.execute(select(User.preferences).where(User.id == ALICE_ID))).scalar_one()
    assert preferences["dashboard_categories"] == []


@pytest.mark.anyio
async def test_put_category_limits_endpoint(real_user):
    await real_user({})
    headers = _auth_headers()
    response = client.put(
        "/categories/limits",
        json={"limits": {"Dining": 5000, "Grocery": None}, "dashboard": ["Dining"]},
        headers=headers,
    )
    assert response.status_code == 200
    rows = {row["name"]: row for row in response.json()}
    assert rows["Dining"]["monthly_limit"] == 5000 and rows["Dining"]["on_dashboard"] is True
    assert rows["Income"]["budgetable"] is False
    assert rows["Grocery"]["default_budget_share"] == 0.10

    response = client.put(
        "/categories/limits",
        json={"limits": {"Rent": 1, "Nope": 2}, "dashboard": None},
        headers=headers,
    )
    assert response.status_code == 400
    assert (await _by_name())["Rent"].monthly_limit is None


@pytest.mark.anyio
async def test_post_existing_category_returns_saved_limit_and_pick(real_user):
    await real_user({})
    await set_category_limits(ALICE_ID, {"Dining": 900}, ["Dining"])
    response = client.post("/categories", json={"name": "dining"}, headers=_auth_headers())
    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Dining"
    assert body["monthly_limit"] == 900 and body["on_dashboard"] is True
