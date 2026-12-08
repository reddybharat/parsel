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
from tracker.models import Transaction, UserBank
from tracker.schemas import ReviewedImportRequest, ReviewedImportRow
from tracker.services import (
    get_dashboard_overview,
    import_reviewed_transactions,
    preview_transactions_import,
)

pytestmark = pytest.mark.anyio

USER_ID = uuid.UUID("55555555-5555-5555-5555-555555555555")


def test_validate_bank_name_accepts_catalog_custom_and_rejects_others():
    assert bank_service.validate_bank_name("SBI") == "SBI"
    assert bank_service.validate_bank_name(" Kotak ") == "Kotak"
    assert bank_service.validate_bank_name("sbi") == "SBI"
    assert bank_service.validate_bank_name("icici") == "ICICI"
    assert bank_service.validate_bank_name("idfc first") == "IDFC FIRST"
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
    assert (await _add(real_user, "Canara")).bank == "Canara"
    assert (await _add(real_user, "Bandhan")).bank == "Bandhan"
    assert (await _add(real_user, "Kotak")).bank == "Kotak"
    assert await bank_service.list_profile_bank_names(real_user) == [
        "SBI", "Kotak", "Bandhan", "Canara",
    ]
    with pytest.raises(ValueError, match="at most 40"):
        await _add(real_user, "x" * 41)


async def test_unregistered_suggestions_stay_catalog_only(real_user):
    async with get_connection() as session:
        for bank in ("Canara", "Slice"):
            session.add(
                Transaction(
                    id=uuid.uuid4(), user_id=real_user, amount=1, is_debit=True,
                    category="Misc", bank=bank, transaction_date=date(2026, 3, 1),
                )
            )
    assert await bank_service.list_unregistered_transaction_banks(real_user) == ["Slice"]


async def test_transaction_requires_custom_bank_on_profile(real_user):
    await _add(real_user, "Canara")
    assert await bank_service.assert_bank_writable(real_user, "  Canara ") == "Canara"
    with pytest.raises(ValueError, match="not an active bank"):
        await bank_service.assert_bank_writable(real_user, "Bandhan")


async def test_bank_filter_returns_custom_bank_rows(real_user):
    await _add(real_user, "Canara")
    await _add(real_user, "SBI")
    async with get_connection() as session:
        for bank in ("Canara", "SBI"):
            session.add(
                Transaction(
                    id=uuid.uuid4(), user_id=real_user, amount=10, is_debit=True,
                    category="Misc", bank=bank, transaction_date=date.today(),
                    description=f"on {bank}",
                )
            )
    overview = await get_dashboard_overview(user_id=real_user, banks=[" Canara"])
    assert [item["bank"] for item in overview["recent"]["items"]] == ["Canara"]


async def test_pdf_import_for_custom_bank_reads_its_layout(real_user):
    from test_transaction_import import _make_text_pdf

    await _add(real_user, "Canara")
    pdf = _make_text_pdf(
        [
            "S No.   Transaction Date   Transaction Remarks   Withdrawal Amount (INR )   Deposit Amount (INR )   Balance (INR )",
            "",
            "1       02/07/2026         UPI/Coffee Shop       100.00                                             900.00",
            "                           Payment from phone",
            "2       03/07/2026         NEFT SALARY                                      500.00                  1,400.00",
            "",
            "Opening Balance 1,000.00",
        ]
    )
    preview = await preview_transactions_import(
        pdf, user_id=real_user, bank="Canara", filename="statement.pdf"
    )
    assert preview.file_errors == []
    assert [(r.bank, r.amount, r.is_debit, r.description) for r in preview.rows] == [
        ("Canara", "100.00", "true", "UPI/Coffee Shop Payment from phone"),
        ("Canara", "500.00", "false", "NEFT SALARY"),
    ]
    assert preview.reconciled_row_count == preview.checkable_row_count == 2


async def test_custom_bank_matches_profile_ignoring_case(real_user):
    await _add(real_user, "Canara")
    with pytest.raises(HTTPException) as exc:
        await _add(real_user, "canara")
    assert exc.value.status_code == 409
    assert await bank_service.assert_bank_writable(real_user, "canara") == "Canara"


async def test_reviewed_import_stores_profile_spelling(real_user):
    await _add(real_user, "Canara")
    payload = ReviewedImportRequest(
        rows=[
            ReviewedImportRow(
                source_row=2, amount=100, category="Grocery", bank="canara",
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
    assert banks == ["Canara"]


def test_bank_name_rejects_path_separators():
    for bad in ("A/B Credit", r"A\B"):
        with pytest.raises(ValueError, match="can't contain"):
            bank_service.validate_bank_name(bad)


async def test_profile_bank_lookups_return_profile_spelling(real_user):
    await _add(real_user, "My Bank")
    assert await bank_service.assert_bank_on_profile(real_user, "my bank") == "My Bank"
    updated = await bank_service.update_user_bank(real_user, bank="MY BANK", is_active=True)
    assert updated.bank == "My Bank"
