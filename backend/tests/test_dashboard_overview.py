"""Tests for dashboard overview aggregates."""

from datetime import date, datetime
import os
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

import pytest
from sqlalchemy import delete

os.environ.setdefault("JWT_SECRET", "test-secret-key-for-pytest-only!!")

from auth.models import User
from common.database import get_connection
from tracker.constants import (
    INVESTMENTS_CATEGORY,
    NON_SPEND_CATEGORIES,
    SELF_TRANSFER_CATEGORY,
    SYSTEM_CATEGORIES,
    WALLET_TOP_UP_CATEGORY,
)
from tracker.schemas import DashboardOverviewResponse
from tracker.services import (
    _PORTFOLIO_SQL,
    _dashboard_bounds,
    _get_bank_freshness,
    _get_dashboard_aggregates,
    _get_portfolio_balance,
    _normalize_banks_filter,
    _parse_focus_month,
    get_dashboard_overview,
)
from tracker.models import Transaction

pytestmark = pytest.mark.anyio


async def test_transfer_categories_are_global_non_spend_categories():
    assert SELF_TRANSFER_CATEGORY in SYSTEM_CATEGORIES
    assert WALLET_TOP_UP_CATEGORY in SYSTEM_CATEGORIES
    assert NON_SPEND_CATEGORIES == (
        INVESTMENTS_CATEGORY,
        SELF_TRANSFER_CATEGORY,
        WALLET_TOP_UP_CATEGORY,
    )


async def test_money_lent_is_a_global_category_that_still_counts_as_spend():
    assert "Money Lent" in SYSTEM_CATEGORIES
    assert "Money Lent" not in NON_SPEND_CATEGORIES


def test_parse_focus_month_defaults_and_parses():
    assert _parse_focus_month(None) == date.today().replace(day=1)
    assert _parse_focus_month("2025-03") == date(2025, 3, 1)
    with pytest.raises(ValueError, match="YYYY-MM"):
        _parse_focus_month("2025-13")


def test_dashboard_bounds_uses_focus_month():
    bounds = _dashboard_bounds(12, date(2025, 6, 1))
    assert bounds["month_now_start"] == date(2025, 6, 1)
    assert bounds["month_next_start"] == date(2025, 7, 1)
    assert bounds["prev_month_start"] == date(2025, 5, 1)
    assert bounds["trend_start"] == date(2024, 7, 1)


def test_normalize_banks_filter():
    assert _normalize_banks_filter(None) is None
    assert _normalize_banks_filter([]) is None
    assert _normalize_banks_filter(["SBI", "Kotak", "SBI"]) == ["SBI", "Kotak"]
    assert _normalize_banks_filter(["sbi", " HDFC  Bank "]) == ["SBI", "HDFC Bank"]
    with pytest.raises(ValueError, match="at most"):
        _normalize_banks_filter(["x" * 41])


def _aggregate_row(**overrides):
    base = {
        "current_month_spend": 300.0,
        "previous_month_spend": 250.0,
        "trend_rows": "[]",
        "total_inflow": 5000.0,
        "current_month_investments": 800.0,
        "top_category": '{"category": "Grocery", "spend": 150.0}',
        "category_spend_rows": (
            '[{"category": "Grocery", "spend": 150.0, "prev_spend": 100.0, "txn_count": 4},'
            ' {"category": "Dining", "spend": 80.0, "prev_spend": 0, "txn_count": 2}]'
        ),
        "month_label": "Jul 2026",
        "daily_total": 300.0,
        "daily_series_rows": (
            '[{"bank": "SBI", "points": [{"day": 1, "spend": 300.0}]}]'
        ),
    }
    base.update(overrides)
    return base


async def test_get_dashboard_aggregates_parses_category_spend_sorted():
    bounds = {
        "month_now_start": date(2026, 7, 1),
        "month_next_start": date(2026, 8, 1),
        "prev_month_start": date(2026, 6, 1),
        "trend_start": date(2025, 8, 1),
    }
    mock_result = MagicMock()
    mock_result.mappings.return_value.first.return_value = _aggregate_row()

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=mock_result)

    mock_cm = AsyncMock()
    mock_cm.__aenter__.return_value = mock_session
    mock_cm.__aexit__.return_value = None

    with patch("tracker.services.get_readonly_connection", return_value=mock_cm):
        result = await _get_dashboard_aggregates(
            bounds,
            months=12,
            user_id=uuid.UUID("55555555-5555-5555-5555-555555555555"),
            banks=["SBI", "Kotak"],
        )

    statement, params = mock_session.execute.await_args.args
    sql = " ".join(str(statement).split())
    assert sql.count(
        "category NOT IN ( :investments_category, :self_transfer_category, "
        ":wallet_top_up_category )"
    ) == 6
    assert "cm.category = :investments_category" in sql
    assert (
        "WHEN cm.is_debit = FALSE AND cm.category NOT IN "
        "(:self_transfer_category, :wallet_top_up_category)"
    ) in sql
    assert "total_outflow" not in sql
    assert sql.count("NOT :filter_banks OR") == 4
    assert params["investments_category"] == INVESTMENTS_CATEGORY
    assert params["self_transfer_category"] == SELF_TRANSFER_CATEGORY
    assert params["wallet_top_up_category"] == WALLET_TOP_UP_CATEGORY
    assert params["filter_banks"] is True
    assert params["banks_json"] == '["SBI", "Kotak"]'
    assert params["filter_chart_category"] is False
    assert params["chart_category"] == ""

    items = result["category_spend"]["items"]
    assert len(items) == 2
    assert items[0] == {
        "category": "Grocery",
        "spend": 150.0,
        "prev_spend": 100.0,
        "txn_count": 4,
    }
    assert items[1] == {
        "category": "Dining",
        "spend": 80.0,
        "prev_spend": 0.0,
        "txn_count": 2,
    }
    assert all(item["category"] != INVESTMENTS_CATEGORY for item in items)

    # Portfolio net is no longer computed here; daily spend is per-bank series.
    assert "portfolio_net" not in result["summary"]
    series = result["daily_spend"]["series"]
    assert series == [{"bank": "SBI", "points": [{"day": 1, "spend": 300.0}]}]


async def test_get_dashboard_overview_merges_portfolio_and_profile_banks():
    aggregates = {
        "summary": {
            "current_month_spend": 0.0,
            "previous_month_spend": 0.0,
            "spend_delta_pct": None,
        },
        "trend_points": [],
        "highlights": {
            "top_category": {"category": None, "spend": 0.0},
            "total_inflow": 0.0,
            "current_month_investments": 0.0,
        },
        "daily_spend": {"month_label": "Jul 2026", "total": 0.0, "series": []},
        "category_spend": {"items": [{"category": "Grocery", "spend": 42.0}]},
    }

    with (
        patch(
            "tracker.services._get_dashboard_aggregates",
            new_callable=AsyncMock,
            return_value=aggregates,
        ) as aggregates_mock,
        patch(
            "tracker.services._get_dashboard_recent",
            new_callable=AsyncMock,
            return_value=[],
        ) as recent_mock,
        patch(
            "tracker.services._get_dashboard_biggest",
            new_callable=AsyncMock,
            return_value=[],
        ) as biggest_mock,
        patch(
            "tracker.services._get_dashboard_investments",
            new_callable=AsyncMock,
            return_value={"previous_total": 0.0, "items": [], "missing": []},
        ) as investments_mock,
        patch(
            "tracker.services.bank_service.list_profile_bank_names",
            new_callable=AsyncMock,
            return_value=["SBI", "Kotak", "Slice"],
        ),
        patch(
            "tracker.services._get_portfolio_balance",
            new_callable=AsyncMock,
            return_value={"portfolio_net": 145000.0, "missing_opening_banks": ["Slice"]},
        ) as portfolio_mock,
        patch(
            "tracker.services._get_bank_freshness",
            new_callable=AsyncMock,
            return_value=[
                {
                    "bank": "SBI",
                    "last_transaction_date": date(2026, 7, 30),
                    "last_added_at": None,
                }
            ],
        ) as freshness_mock,
    ):
        result = await get_dashboard_overview(
            months=12,
            recent_limit=12,
            user_id=uuid.UUID("55555555-5555-5555-5555-555555555555"),
            month="2026-07",
            banks=["Kotak"],
            chart_category="  Grocery ",
        )

    assert aggregates_mock.await_args.kwargs["chart_category"] == "Grocery"
    assert result["category_spend"]["items"] == [{"category": "Grocery", "spend": 42.0}]
    # Dashboard picker shows all profile banks (active + inactive).
    assert result["active_banks"] == ["SBI", "Kotak", "Slice"]
    # Portfolio net + missing hint merged into summary.
    assert result["summary"]["portfolio_net"] == 145000.0
    assert result["summary"]["missing_opening_banks"] == ["Slice"]
    aggregates_mock.assert_awaited_once()
    assert aggregates_mock.await_args.kwargs["banks"] == ["Kotak"]
    assert aggregates_mock.await_args.args[0]["month_now_start"] == date(2026, 7, 1)
    recent_mock.assert_awaited_once()
    assert recent_mock.await_args.kwargs["banks"] == ["Kotak"]
    assert biggest_mock.await_args.kwargs["banks"] == ["Kotak"]
    assert investments_mock.await_args.kwargs["banks"] == ["Kotak"]
    assert result["biggest"] == {"items": []}
    portfolio_mock.assert_awaited_once()
    assert portfolio_mock.await_args.kwargs["banks"] == ["Kotak"]
    # Freshness is never bank- or month-filtered.
    freshness_mock.assert_awaited_once_with(
        user_id=uuid.UUID("55555555-5555-5555-5555-555555555555")
    )
    assert result["freshness"][0]["bank"] == "SBI"
    DashboardOverviewResponse.model_validate(result)


async def test_get_bank_freshness_maps_rows():
    mock_result = MagicMock()
    mock_result.mappings.return_value.all.return_value = [
        {
            "bank": "SBI",
            "last_transaction_date": date(2026, 7, 30),
            "last_added_at": datetime(2026, 8, 2, 9, 0),
        },
        {"bank": "Slice", "last_transaction_date": None, "last_added_at": None},
    ]
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=mock_result)
    mock_cm = AsyncMock()
    mock_cm.__aenter__.return_value = mock_session
    mock_cm.__aexit__.return_value = None

    with patch("tracker.services.get_readonly_connection", return_value=mock_cm):
        rows = await _get_bank_freshness(user_id=uuid.UUID(int=1))

    sql = " ".join(str(mock_session.execute.await_args.args[0]).split())
    assert "FROM user_banks ub LEFT JOIN transactions t" in sql
    assert rows[1] == {
        "bank": "Slice",
        "last_transaction_date": None,
        "last_added_at": None,
    }
    assert rows[0]["last_added_at"] == datetime(2026, 8, 2, 9, 0)


def test_portfolio_sql_sums_closing_balances_per_bank():
    """Closing = opening + signed txns, summed across covered banks; late-opening
    banks are reported as missing rather than counted."""
    sql = " ".join(_PORTFOLIO_SQL.split())
    # Signed roll-forward per bank.
    assert "CASE WHEN t.is_debit THEN -t.amount ELSE t.amount END" in sql
    assert "c.opening_balance" in sql
    assert "GROUP BY c.bank, c.opening_balance" in sql
    # Only banks whose opening month is on/before the focus month are covered.
    assert "WHERE opening_month <= :month_now_start" in sql
    # Late-opening banks surface as a hint.
    assert "opening_month > :month_now_start" in sql
    # Portfolio net is the sum of per-bank closings.
    assert "SUM(closing)" in sql
    # Each covered bank's closing is returned alongside the total.
    assert "AS bank_balances" in sql


async def test_get_portfolio_balance_parses_and_binds_bank_filter():
    mock_result = MagicMock()
    mock_result.mappings.return_value.first.return_value = {
        "portfolio_net": 145000.0,
        "missing_opening_banks": '["Slice"]',
        "bank_balances": '[{"bank": "Kotak", "balance": 145000.0}]',
    }
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=mock_result)
    mock_cm = AsyncMock()
    mock_cm.__aenter__.return_value = mock_session
    mock_cm.__aexit__.return_value = None

    bounds = {
        "month_now_start": date(2026, 7, 1),
        "month_next_start": date(2026, 8, 1),
    }
    with patch("tracker.services.get_readonly_connection", return_value=mock_cm):
        result = await _get_portfolio_balance(
            bounds,
            user_id=uuid.UUID("55555555-5555-5555-5555-555555555555"),
            banks=["SBI", "Kotak"],
        )

    assert result == {
        "portfolio_net": 145000.0,
        "missing_opening_banks": ["Slice"],
        "bank_balances": [{"bank": "Kotak", "balance": 145000.0}],
    }
    _, params = mock_session.execute.await_args.args
    assert params["filter_banks"] is True
    assert params["banks_json"] == '["SBI", "Kotak"]'
    assert params["month_now_start"] == date(2026, 7, 1)


async def test_get_portfolio_balance_all_banks_when_unfiltered():
    mock_result = MagicMock()
    mock_result.mappings.return_value.first.return_value = {
        "portfolio_net": 0.0,
        "missing_opening_banks": "[]",
    }
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=mock_result)
    mock_cm = AsyncMock()
    mock_cm.__aenter__.return_value = mock_session
    mock_cm.__aexit__.return_value = None

    bounds = {
        "month_now_start": date(2026, 7, 1),
        "month_next_start": date(2026, 8, 1),
    }
    with patch("tracker.services.get_readonly_connection", return_value=mock_cm):
        result = await _get_portfolio_balance(
            bounds,
            user_id=uuid.UUID("55555555-5555-5555-5555-555555555555"),
            banks=None,
        )

    assert result["missing_opening_banks"] == []
    _, params = mock_session.execute.await_args.args
    assert params["filter_banks"] is False
    assert params["banks_json"] == "[]"


async def test_get_dashboard_overview_rejects_invalid_bank():
    with pytest.raises(ValueError, match="at most"):
        await get_dashboard_overview(
            user_id=uuid.UUID("55555555-5555-5555-5555-555555555555"),
            banks=["x" * 41],
        )


async def test_chart_category_narrows_only_the_spend_charts():
    user_id = uuid.uuid4()
    user = User(
        id=user_id,
        username=f"trend-{user_id}",
        email=f"{user_id}@example.com",
        password_hash="x",
    )

    def debit(amount: int, category: str, day: date) -> Transaction:
        return Transaction(
            id=uuid.uuid4(),
            user_id=user_id,
            amount=amount,
            is_debit=True,
            category=category,
            bank="SBI",
            transaction_date=day,
        )

    txns = [
        debit(100, "Groceries", date(2026, 6, 3)),
        debit(40, "Dining", date(2026, 6, 4)),
        debit(250, "Groceries", date(2026, 7, 2)),
        debit(60, "Dining", date(2026, 7, 5)),
        debit(1000, INVESTMENTS_CATEGORY, date(2026, 7, 6)),
    ]
    async with get_connection() as session:
        session.add(user)
        await session.flush()
        session.add_all(txns)

    bounds = _dashboard_bounds(2, date(2026, 7, 1))

    async def trend(category: str | None) -> tuple[list[float], dict]:
        result = await _get_dashboard_aggregates(
            bounds, 2, user_id=user_id, chart_category=category
        )
        return [point["spend"] for point in result["trend_points"]], result

    try:
        all_spend, all_result = await trend(None)
        groceries, groceries_result = await trend("Groceries")
        invested, invested_result = await trend(INVESTMENTS_CATEGORY)
        unknown, _ = await trend("Nope")
    finally:
        async with get_connection() as session:
            await session.execute(delete(Transaction).where(Transaction.user_id == user_id))
            await session.execute(delete(User).where(User.id == user_id))

    assert all_spend == [140.0, 310.0]
    assert groceries == [100.0, 250.0]
    assert invested == [0.0, 1000.0]
    assert unknown == [0.0, 0.0]

    def july_daily(result: dict) -> tuple[float, dict[int, float]]:
        daily = result["daily_spend"]
        (sbi,) = daily["series"]
        return daily["total"], {p["day"]: p["spend"] for p in sbi["points"] if p["spend"]}

    assert july_daily(all_result) == (310.0, {2: 250.0, 5: 60.0})
    assert july_daily(groceries_result) == (250.0, {2: 250.0})
    assert july_daily(invested_result) == (1000.0, {6: 1000.0})
    # Everything outside the two charts ignores the category.
    assert groceries_result["summary"] == all_result["summary"]
    assert groceries_result["category_spend"] == all_result["category_spend"]


async def test_inflow_skips_own_account_transfers():
    user_id = uuid.uuid4()
    user = User(
        id=user_id,
        username=f"inflow-{user_id}",
        email=f"{user_id}@example.com",
        password_hash="x",
    )

    def txn(amount: int, category: str, *, is_debit: bool) -> Transaction:
        return Transaction(
            id=uuid.uuid4(),
            user_id=user_id,
            amount=amount,
            is_debit=is_debit,
            category=category,
            bank="SBI",
            transaction_date=date(2026, 7, 10),
        )

    txns = [
        txn(50000, "Salary", is_debit=False),
        txn(300, "Refund", is_debit=False),
        txn(20000, SELF_TRANSFER_CATEGORY, is_debit=False),
        txn(1500, WALLET_TOP_UP_CATEGORY, is_debit=False),
        txn(20000, SELF_TRANSFER_CATEGORY, is_debit=True),
        txn(8000, INVESTMENTS_CATEGORY, is_debit=True),
        txn(1200, "Groceries", is_debit=True),
    ]
    async with get_connection() as session:
        session.add(user)
        await session.flush()
        session.add_all(txns)

    try:
        result = await _get_dashboard_aggregates(
            _dashboard_bounds(1, date(2026, 7, 1)), 1, user_id=user_id
        )
    finally:
        async with get_connection() as session:
            await session.execute(delete(Transaction).where(Transaction.user_id == user_id))
            await session.execute(delete(User).where(User.id == user_id))

    assert result["highlights"]["total_inflow"] == 50300.0
    assert result["highlights"]["current_month_investments"] == 8000.0
    assert result["summary"]["current_month_spend"] == 1200.0


async def test_recent_activity_shows_latest_rows_up_to_the_focus_month_end():
    from tracker.services import _get_dashboard_recent

    user_id = uuid.uuid4()
    user = User(id=user_id, username=f"recent-{user_id}", email=f"{user_id}@example.com", password_hash="x")

    def debit(day: date) -> Transaction:
        return Transaction(
            id=uuid.uuid4(), user_id=user_id, amount=100, is_debit=True, category="Dining",
            bank="SBI", transaction_date=day,
        )

    async with get_connection() as session:
        session.add(user)
        await session.flush()
        session.add_all([debit(date(2026, 10, 20)), debit(date(2026, 11, 28)), debit(date(2026, 11, 30))])

    try:
        december = await _get_dashboard_recent(5, _dashboard_bounds(1, date(2026, 12, 1)), user_id=user_id)
        october = await _get_dashboard_recent(5, _dashboard_bounds(1, date(2026, 10, 1)), user_id=user_id)
    finally:
        async with get_connection() as session:
            await session.execute(delete(Transaction).where(Transaction.user_id == user_id))
            await session.execute(delete(User).where(User.id == user_id))

    # A month with no rows yet still shows the latest activity before it; a past month never shows later rows.
    assert [str(row["transaction_date"]) for row in december] == ["2026-11-30", "2026-11-28", "2026-10-20"]
    assert [str(row["transaction_date"]) for row in october] == ["2026-10-20"]


async def _seed(user_id: uuid.UUID, rows: list[tuple]) -> None:
    """rows: (date, amount, category, bank, description, is_debit)."""
    user = User(id=user_id, username=f"seed-{user_id}", email=f"{user_id}@example.com", password_hash="x")
    async with get_connection() as session:
        session.add(user)
        await session.flush()
        session.add_all(
            Transaction(
                id=uuid.uuid4(), user_id=user_id, transaction_date=day, amount=amount, category=category,
                bank=bank, description=description, is_debit=is_debit,
            )
            for day, amount, category, bank, description, is_debit in rows
        )


async def _unseed(user_id: uuid.UUID) -> None:
    async with get_connection() as session:
        await session.execute(delete(Transaction).where(Transaction.user_id == user_id))
        await session.execute(delete(User).where(User.id == user_id))


async def test_biggest_spends_are_the_months_largest_real_spends():
    from tracker.services import _get_dashboard_biggest

    user_id = uuid.uuid4()
    dec = date(2026, 12, 10)
    await _seed(user_id, [
        (dec, 500, "Dining", "SBI", "a", True),
        (dec, 3000, "Groceries", "SBI", "b", True),
        (dec, 20000, SELF_TRANSFER_CATEGORY, "SBI", "own", True),
        (dec, 8000, INVESTMENTS_CATEGORY, "SBI", "sip", True),
        (dec, 1500, WALLET_TOP_UP_CATEGORY, "SBI", "wallet", True),
        (dec, 2000, "Fuel", "SBI", "c", True),
        (dec, 100, "Dining", "SBI", "d", True),
        (dec, 700, "Dining", "SBI", "e", True),
        (dec, 4000, "Shopping", "HDFC Bank", "f", True),
        (dec, 90000, "Salary", "SBI", "pay", False),
        (date(2026, 11, 30), 9999, "Dining", "SBI", "last month", True),
        (date(2027, 1, 1), 9999, "Dining", "SBI", "next month", True),
    ])
    try:
        bounds = _dashboard_bounds(1, date(2026, 12, 1))
        every_bank = await _get_dashboard_biggest(bounds, user_id=user_id)
        sbi_only = await _get_dashboard_biggest(bounds, user_id=user_id, banks=["SBI"])
    finally:
        await _unseed(user_id)

    # Investments, own transfers, wallet top-ups and credits never count; neither do other months.
    assert [row["amount"] for row in every_bank] == [4000, 3000, 2000, 700, 500]
    assert [row["amount"] for row in sbi_only] == [3000, 2000, 700, 500, 100]


async def test_investments_group_by_merchant_and_flag_regular_ones_not_seen_yet():
    from tracker.services import _get_dashboard_investments

    user_id = uuid.uuid4()
    inv = INVESTMENTS_CATEGORY
    await _seed(user_id, [
        (date(2026, 10, 5), 10000, inv, "HDFC Bank", "ACH-AXIS MF BLUECHIP SIP", True),
        (date(2026, 10, 7), 2000, inv, "HDFC Bank", "ACH-MIRAE ELSS TAX SAVER", True),
        (date(2026, 11, 5), 10000, inv, "HDFC Bank", "ACH-AXIS MF BLUECHIP SIP", True),
        (date(2026, 11, 7), 2000, inv, "HDFC Bank", "ACH-MIRAE ELSS TAX SAVER", True),
        (date(2026, 11, 9), 5000, inv, "ICICI Bank", "UPI-ZERODHA BROKING 4411", True),
        (date(2026, 11, 20), 4000, inv, "SBI", "UPI-SMALLCASE ONE OFF", True),
        (date(2026, 12, 3), 5000, inv, "ICICI Bank", "UPI-ZERODHA BROKING 4411", True),
        (date(2026, 12, 5), 10000, inv, "HDFC Bank", "ACH-AXIS MF BLUECHIP SIP", True),
        (date(2026, 12, 16), 3000, inv, "ICICI Bank", "UPI-ZERODHA BROKING 9020", True),
        (date(2026, 12, 8), 900, "Dining", "HDFC Bank", "ACH-MIRAE ELSS TAX SAVER", True),
        # Kotak's statement stops at 27 Nov, so its 10th-of-month SIP isn't overdue, just not imported yet.
        (date(2026, 10, 10), 1500, inv, "Kotak", "NACH-PARAG PARIKH FLEXI SIP", True),
        (date(2026, 11, 10), 1500, inv, "Kotak", "NACH-PARAG PARIKH FLEXI SIP", True),
        (date(2026, 11, 27), 300, "Dining", "Kotak", "ZOMATO", True),
    ])
    try:
        bounds = _dashboard_bounds(1, date(2026, 12, 1))
        current = await _get_dashboard_investments(bounds, user_id=user_id, today=date(2026, 12, 19))
        past = await _get_dashboard_investments(bounds, user_id=user_id, today=date(2027, 1, 5))
        hdfc = await _get_dashboard_investments(bounds, user_id=user_id, banks=["HDFC Bank"], today=date(2026, 12, 19))
    finally:
        await _unseed(user_id)

    assert [(g["label"], g["count"], g["amount"], g["last_date"]) for g in current["items"]] == [
        ("ACH-AXIS MF BLUECHIP SIP", 1, 10000, date(2026, 12, 5)),
        ("UPI-ZERODHA BROKING 9020", 2, 8000, date(2026, 12, 16)),
    ]
    assert current["previous_total"] == 22500
    # Mirae went out on the 7th in Oct and Nov and HDFC's data reaches 8 Dec without it. The one-off
    # Smallcase buy, the Dining row and Kotak's SIP (data ends before its due date) don't count.
    assert [(g["label"], g["amount"]) for g in current["missing"]] == [("ACH-MIRAE ELSS TAX SAVER", 2000)]
    # December is over by January: nothing is "not seen yet" any more.
    assert past["missing"] == []
    assert [g["bank"] for g in hdfc["items"]] == ["HDFC Bank"]
    assert hdfc["previous_total"] == 12000
