"""Tests for per-user bank profile helpers."""

from datetime import date, timedelta
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select

from auth.models import User
from common.database import get_connection
from tracker import bank_service
from tracker.category_service import list_categories
from tracker.models import Transaction, UserBank
from tracker.schemas import ReviewedImportRequest, ReviewedImportRow
from tracker.services import (
    get_dashboard_overview,
    import_reviewed_transactions,
    import_transactions_from_csv,
    preview_transactions_import,
)

pytestmark = pytest.mark.anyio

USER_ID = uuid.UUID("55555555-5555-5555-5555-555555555555")


def test_validate_bank_name_accepts_catalog_custom_and_rejects_others():
    assert bank_service.validate_bank_name("SBI") == "SBI"
    assert bank_service.validate_bank_name(" Kotak ") == "Kotak"
    assert bank_service.validate_bank_name("sbi") == "SBI"
    assert bank_service.validate_bank_name("  HDFC   Bank ") == "HDFC Bank"
    with pytest.raises(ValueError, match="at most 40"):
        bank_service.validate_bank_name("x" * 41)
    with pytest.raises(ValueError, match="select a bank"):
        bank_service.validate_bank_name("")


def test_parse_opening_month_normalizes_to_first():
    assert bank_service.parse_opening_month("2026-03") == date(2026, 3, 1)
    with pytest.raises(ValueError, match="YYYY-MM"):
        bank_service.parse_opening_month("2026-13")
    with pytest.raises(ValueError, match="opening month"):
        bank_service.parse_opening_month("")


def test_parse_opening_month_rejects_future_months():
    # The latest month allowed is tomorrow's (a one-day margin for clients ahead of the server).
    latest = (date.today() + timedelta(days=1)).replace(day=1)
    following = (latest + timedelta(days=32)).replace(day=1)
    assert bank_service.parse_opening_month(latest.strftime("%Y-%m")) == latest
    with pytest.raises(ValueError, match="future"):
        bank_service.parse_opening_month(following.strftime("%Y-%m"))


def test_validate_opening_balance_allows_zero_rejects_negative():
    assert float(bank_service.validate_opening_balance("0")) == 0.0
    assert float(bank_service.validate_opening_balance(50000)) == 50000.0
    with pytest.raises(ValueError, match="negative"):
        bank_service.validate_opening_balance("-1")
    with pytest.raises(ValueError, match="must be a number"):
        bank_service.validate_opening_balance("abc")


async def test_assert_bank_writable_requires_active_profile_bank():
    with patch.object(
        bank_service,
        "list_active_bank_names",
        new_callable=AsyncMock,
        return_value=["SBI", "Kotak"],
    ):
        assert await bank_service.assert_bank_writable(USER_ID, "SBI") == "SBI"
        with pytest.raises(ValueError, match="not an active bank"):
            await bank_service.assert_bank_writable(USER_ID, "Slice")


@pytest.fixture
async def real_user():
    """A real user row in the throwaway SQLite DB, with its banks and transactions cleaned up."""
    user_id = uuid.uuid4()
    async with get_connection() as session:
        session.add(
            User(
                id=user_id,
                username=f"bank-{user_id}",
                email=f"{user_id}@example.com",
                password_hash="x",
            )
        )
    yield user_id
    async with get_connection() as session:
        await session.execute(delete(Transaction).where(Transaction.user_id == user_id))
        await session.execute(delete(UserBank).where(UserBank.user_id == user_id))
        await session.execute(delete(User).where(User.id == user_id))


async def _add(user_id: uuid.UUID, bank: str) -> bank_service.UserBankInfo:
    return await bank_service.add_user_bank(
        user_id, bank=bank, opening_balance=0, opening_month="2026-01"
    )


async def test_custom_and_catalog_banks_saved_and_listed_catalog_first(real_user):
    assert (await _add(real_user, "sbi")).bank == "SBI"
    assert (await _add(real_user, "ICICI")).bank == "ICICI"
    assert (await _add(real_user, "Axis")).bank == "Axis"
    assert (await _add(real_user, "Kotak")).bank == "Kotak"
    assert await bank_service.list_profile_bank_names(real_user) == [
        "SBI", "Kotak", "Axis", "ICICI",
    ]
    with pytest.raises(ValueError, match="at most 40"):
        await _add(real_user, "x" * 41)


async def test_unregistered_suggestions_stay_catalog_only(real_user):
    async with get_connection() as session:
        for bank in ("ICICI", "Slice"):
            session.add(
                Transaction(
                    id=uuid.uuid4(), user_id=real_user, amount=1, is_debit=True,
                    category="Misc", bank=bank, transaction_date=date(2026, 3, 1),
                )
            )
    assert await bank_service.list_unregistered_transaction_banks(real_user) == ["Slice"]


async def test_transaction_requires_custom_bank_on_profile(real_user):
    await _add(real_user, "ICICI")
    assert await bank_service.assert_bank_writable(real_user, "  ICICI ") == "ICICI"
    with pytest.raises(ValueError, match="not an active bank"):
        await bank_service.assert_bank_writable(real_user, "Axis")


async def test_bank_filter_returns_custom_bank_rows(real_user):
    await _add(real_user, "ICICI")
    await _add(real_user, "SBI")
    async with get_connection() as session:
        for bank in ("ICICI", "SBI"):
            session.add(
                Transaction(
                    id=uuid.uuid4(), user_id=real_user, amount=10, is_debit=True,
                    category="Misc", bank=bank, transaction_date=date.today(),
                    description=f"on {bank}",
                )
            )
    overview = await get_dashboard_overview(user_id=real_user, banks=[" ICICI"])
    assert [item["bank"] for item in overview["recent"]["items"]] == ["ICICI"]


async def test_pdf_import_for_custom_bank_is_not_supported(real_user):
    await _add(real_user, "ICICI")
    preview = await preview_transactions_import(
        b"%PDF-1.4", user_id=real_user, bank="ICICI", filename="statement.pdf"
    )
    assert preview.rows == []
    assert "PDF statement import for ICICI is not supported yet" in preview.file_errors[0]


async def test_custom_bank_matches_profile_ignoring_case(real_user):
    await _add(real_user, "ICICI")
    with pytest.raises(HTTPException) as exc:
        await _add(real_user, "icici")
    assert exc.value.status_code == 409
    assert await bank_service.assert_bank_writable(real_user, "icici") == "ICICI"


async def test_csv_preview_flags_row_bank_not_on_profile(real_user):
    await _add(real_user, "SBI")
    csv_bytes = (
        b"transaction_date,category,amount,is_debit,bank\n"
        b"2026-03-01,Grocery,100,true,sbi\n"
        b"2026-03-02,Grocery,50,true,ICICI\n"
    )
    preview = await preview_transactions_import(csv_bytes, user_id=real_user, bank="SBI")
    ready, other = preview.rows
    assert ready.is_ready is True and ready.bank == "SBI"
    assert other.is_ready is False
    assert [issue.code for issue in other.issues if issue.field == "bank"] == ["inactive_bank"]
    assert preview.valid_row_count == 1


async def test_csv_import_skips_rows_for_banks_not_on_profile(real_user):
    await _add(real_user, "SBI")
    csv_bytes = (
        b"transaction_date,category,amount,is_debit,bank\n"
        b"2026-03-01,Grocery,100,true,sbi\n"
        b"2026-03-02,Grocery,50,true,ICICI\n"
    )
    inserted, errors, _ = await import_transactions_from_csv(
        csv_bytes, user_id=real_user, bank="SBI"
    )
    assert inserted == 1
    assert any('"ICICI" is not an active bank' in error for error in errors)
    async with get_connection() as session:
        banks = (
            await session.execute(select(Transaction.bank).where(Transaction.user_id == real_user))
        ).scalars().all()
    assert banks == ["SBI"]


async def test_reviewed_import_stores_profile_spelling(real_user):
    await _add(real_user, "ICICI")
    payload = ReviewedImportRequest(
        rows=[
            ReviewedImportRow(
                source_row=2, amount=100, category="Grocery", bank="icici",
                transaction_date=date(2026, 3, 1), is_debit=True,
            )
        ],
        approved_new_categories=[],
    )
    result = await import_reviewed_transactions(payload, user_id=real_user)
    assert result.inserted == 1 and result.errors == []
    async with get_connection() as session:
        banks = (
            await session.execute(select(Transaction.bank).where(Transaction.user_id == real_user))
        ).scalars().all()
    assert banks == ["ICICI"]


def test_bank_name_rejects_path_separators():
    for bad in ("A/B Credit", r"A\B"):
        with pytest.raises(ValueError, match="can't contain"):
            bank_service.validate_bank_name(bad)


async def test_profile_bank_lookups_return_profile_spelling(real_user):
    await _add(real_user, "My Bank")
    assert await bank_service.assert_bank_on_profile(real_user, "my bank") == "My Bank"
    updated = await bank_service.update_user_bank(real_user, bank="MY BANK", is_active=True)
    assert updated.bank == "My Bank"


async def test_csv_import_creates_no_category_for_skipped_rows(real_user):
    await _add(real_user, "SBI")
    csv_bytes = (
        b"transaction_date,category,amount,is_debit,bank\n"
        b"2026-03-02,Pets,50,true,ICICI\n"
    )
    inserted, errors, created = await import_transactions_from_csv(
        csv_bytes, user_id=real_user, bank="SBI", create_missing_categories=True
    )
    assert inserted == 0 and created == []
    assert any('"ICICI" is not an active bank' in error for error in errors)
    assert "Pets" not in {info.name for info in await list_categories(real_user)}
