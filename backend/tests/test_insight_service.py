"""Rule-based insights on a real SQLite test database: each rule's minimum, fair windows, incomplete data,
bank filter, and that every card's numbers match the dashboard and the ledger link behind it."""

from datetime import date
from decimal import Decimal
import os
import uuid

import pytest
from sqlalchemy import delete, update

os.environ.setdefault("JWT_SECRET", "test-secret-key-for-pytest-only!!")

from auth.models import User
from common.database import get_connection
from tracker.insight_service import get_monthly_insight
from tracker.models import Transaction, UserBank
from tracker.router.transactions import search_transactions
from tracker.services import _dashboard_bounds, _get_dashboard_aggregates

pytestmark = pytest.mark.anyio

DEC_19 = date(2026, 12, 19)


class Ledger:
    """A throwaway user with profile banks and transactions, removed afterwards."""

    def __init__(self, banks=("HDFC",), preferences=None):
        self.user = User(
            id=uuid.uuid4(), username=f"insight-{uuid.uuid4()}", email=f"{uuid.uuid4()}@example.com",
            password_hash="x", preferences=preferences or {},
        )
        self.banks = banks
        self.txns: list[Transaction] = []

    def add(self, amount, category, day, bank=None, description=None, is_debit=True):
        self.txns.append(Transaction(
            id=uuid.uuid4(), user_id=self.user.id, amount=Decimal(str(amount)), is_debit=is_debit,
            category=category, bank=bank or self.banks[0], transaction_date=day, description=description,
        ))
        return self

    async def __aenter__(self):
        async with get_connection() as session:
            session.add(self.user)
            await session.flush()
            session.add_all([
                UserBank(id=uuid.uuid4(), user_id=self.user.id, bank=bank, opening_balance=Decimal("0"),
                         opening_month=date(2026, 1, 1))
                for bank in self.banks
            ])
            session.add_all(self.txns)
        return self

    async def __aexit__(self, *exc):
        async with get_connection() as session:
            await session.execute(delete(Transaction).where(Transaction.user_id == self.user.id))
            await session.execute(delete(UserBank).where(UserBank.user_id == self.user.id))
            await session.execute(delete(User).where(User.id == self.user.id))

    async def insights(self, month="2026-11", banks=None, today=DEC_19):
        result = await get_monthly_insight(self.user.id, month, banks, today=today)
        return None if result is None else result["insights"]

    async def ledger(self, link):
        """What the See them link shows: (row count, ₹ total), through the ledger's own search endpoint."""
        result = await search_transactions(
            start_date=date.fromisoformat(link["start"]), end_date=date.fromisoformat(link["end"]),
            q=link.get("q"), category=link.get("category"), payment_method=None, bank=link.get("bank"),
            is_debit={"debit": True, "credit": False}.get(link.get("direction")),
            sort_column="transaction_date", sort_desc=True, page=1, page_size=50, current_user=self.user,
        )
        return result.total, float(sum(item.amount for item in result.items))


def by_kind(cards, kind):
    return [card for card in cards if card["kind"] == kind]


def keep_fresh(ledger, *banks, day=date(2026, 12, 18)):
    """A December row per bank, so November's data counts as complete."""
    for bank in banks or ledger.banks:
        ledger.add(50, "Misc", day, bank=bank)
    return ledger


async def test_category_change_names_the_one_big_payment_and_link_shows_the_same_rows():
    ledger = Ledger()
    for amount in (2000, 1900, 2000):
        ledger.add(amount, "Dining", date(2026, 10, 10))
    for amount in (1600, 2300, 2300, 2200):
        ledger.add(amount, "Dining", date(2026, 11, 12))
    keep_fresh(ledger)
    async with ledger:
        (card,) = by_kind(await ledger.insights(), "Change")
        assert card["sentence"] == "Dining ₹8,400 in Nov, up 42% from ₹5,900 in Oct, mostly one ₹2,300 payment."
        assert card["basis"] == "All banks · 4 transactions · Nov vs Oct"
        assert await ledger.ledger(card["link"]) == (4, 8400.0)


async def test_change_just_below_the_minimum_shows_nothing():
    ledger = Ledger().add(5000, "Dining", date(2026, 10, 10)).add(5990, "Dining", date(2026, 11, 10))
    keep_fresh(ledger)
    async with ledger:
        assert await ledger.insights() == []


async def test_change_needs_the_percent_minimum_too():
    # +₹1,500 clears the rupee minimum but is only 15%.
    ledger = Ledger().add(10000, "Rent", date(2026, 10, 1)).add(11500, "Rent", date(2026, 11, 1))
    keep_fresh(ledger)
    async with ledger:
        assert by_kind(await ledger.insights(), "Change") == []


async def test_month_in_progress_compares_the_same_days_of_last_month():
    ledger = Ledger()
    ledger.add(4000, "Dining", date(2026, 11, 10)).add(4400, "Dining", date(2026, 11, 25))
    ledger.add(5200, "Dining", date(2026, 12, 10)).add(50, "Misc", date(2026, 12, 17))
    async with ledger:
        (card,) = by_kind(await ledger.insights(month="2026-12"), "Change")
        assert card["sentence"] == "Dining ₹5,200 by 17 Dec, up 30% from ₹4,000 by 17 Nov."
        assert "1–17 Dec vs 1–17 Nov" in card["basis"]


async def test_bank_without_this_months_statement_hides_comparisons_but_not_budgets():
    ledger = Ledger(banks=("HDFC", "SBI"), preferences={"category_limits": {"shopping": 6000}})
    ledger.add(3000, "Dining", date(2026, 11, 5), bank="HDFC").add(900, "Grocery", date(2026, 11, 30), bank="SBI")
    ledger.add(9000, "Dining", date(2026, 12, 3), bank="HDFC").add(6600, "Shopping", date(2026, 12, 4), bank="HDFC")
    ledger.add(50, "Misc", date(2026, 12, 18), bank="HDFC")
    async with ledger:
        cards = await ledger.insights(month="2026-12")
        assert [card["kind"] for card in cards] == ["Budget", "Data"]
        assert cards[0]["sentence"] == "Shopping is ₹600 over its ₹6,000 budget so far."
        assert cards[1]["sentence"] == (
            "SBI data ends 30 Nov. Import its December statement to compare December with November."
        )
        assert cards[1]["action"] == "import"


async def test_a_bank_with_no_activity_last_month_does_not_block_comparisons():
    ledger = Ledger(banks=("HDFC", "SBI"))
    ledger.add(100, "Misc", date(2026, 9, 1), bank="SBI")
    ledger.add(2000, "Dining", date(2026, 10, 5), bank="HDFC").add(5000, "Dining", date(2026, 11, 5), bank="HDFC")
    keep_fresh(ledger, "HDFC")
    async with ledger:
        assert len(by_kind(await ledger.insights(), "Change")) == 1


async def test_a_bank_switched_off_in_settings_does_not_block_comparisons():
    ledger = Ledger(banks=("HDFC", "SBI"))
    ledger.add(2000, "Dining", date(2026, 10, 5), bank="HDFC").add(5000, "Dining", date(2026, 11, 5), bank="HDFC")
    ledger.add(300, "Misc", date(2026, 10, 2), bank="SBI")
    keep_fresh(ledger, "HDFC")
    async with ledger:
        assert by_kind(await ledger.insights(), "Data")
        async with get_connection() as session:
            await session.execute(
                update(UserBank).where(UserBank.user_id == ledger.user.id, UserBank.bank == "SBI").values(is_active=False)
            )
        cards = await ledger.insights()
        assert by_kind(cards, "Data") == [] and len(by_kind(cards, "Change")) == 1


async def test_bank_filter_counts_only_that_bank_and_hides_budgets():
    ledger = Ledger(banks=("HDFC", "SBI"), preferences={"category_limits": {"dining": 1000}})
    ledger.add(2000, "Dining", date(2026, 10, 5), bank="HDFC").add(4000, "Dining", date(2026, 11, 5), bank="HDFC")
    ledger.add(9000, "Dining", date(2026, 11, 6), bank="SBI").add(9000, "Dining", date(2026, 10, 6), bank="SBI")
    keep_fresh(ledger)
    async with ledger:
        everything = await ledger.insights()
        assert by_kind(everything, "Budget")
        cards = await ledger.insights(banks=["HDFC"])
        assert by_kind(cards, "Budget") == []
        (card,) = by_kind(cards, "Change")
        assert card["sentence"] == "Dining ₹4,000 in Nov, up 100% from ₹2,000 in Oct."
        assert card["basis"].startswith("HDFC · ")
        assert card["link"]["bank"] == "HDFC"
        assert await ledger.ledger(card["link"]) == (1, 4000.0)


async def test_budget_over_matches_the_ledger():
    ledger = Ledger(preferences={"category_limits": {"shopping": 6000}})
    for amount in (3000, 2800, 2000):
        ledger.add(amount, "Shopping", date(2026, 11, 8))
    keep_fresh(ledger)
    async with ledger:
        (card,) = by_kind(await ledger.insights(), "Budget")
        assert card["sentence"] == "Shopping is ₹1,800 over its ₹6,000 budget."
        assert await ledger.ledger(card["link"]) == (3, 7800.0)


async def test_vs_average_and_trend_match_the_dashboard():
    ledger = Ledger()
    for month, transport, other in ((8, 900, 43700), (9, 1950, 49350), (10, 2950, 41700), (11, 4000, 34420)):
        ledger.add(transport, "Transportation", date(2026, month, 3)).add(other, "Rent", date(2026, month, 1))
    ledger.add(25000, "Investments", date(2026, 11, 2))
    keep_fresh(ledger)
    async with ledger:
        cards = await ledger.insights()
        (average,) = by_kind(cards, "vs average")
        assert average["sentence"] == "₹38,420 spent in Nov, 18% below your Aug–Oct average of ₹46,850."
        aggregates = await _get_dashboard_aggregates(
            _dashboard_bounds(1, date(2026, 11, 1)), 1, user_id=ledger.user.id
        )
        assert aggregates["summary"]["current_month_spend"] == 38420.0
        (trend,) = by_kind(cards, "Trend")
        assert trend["sentence"] == "Transportation rose 3 months in a row: ₹900 → ₹1,950 → ₹2,950 → ₹4,000."
        assert await ledger.ledger(trend["link"]) == (4, 9800.0)


async def test_history_cards_need_every_earlier_month():
    ledger = Ledger()
    for month, transport in ((9, 1950), (10, 2950), (11, 4000)):
        ledger.add(transport, "Transportation", date(2026, month, 3))
    keep_fresh(ledger)
    async with ledger:
        cards = await ledger.insights()
        assert by_kind(cards, "vs average") == [] and by_kind(cards, "Trend") == []


async def test_top_merchant_needs_five_and_matches_the_ledger_search():
    ledger = Ledger()
    for day in range(1, 6):
        ledger.add(200 + day, "Dining", date(2026, 11, day), description=f"UPI/DR/88{day}/SWIGGY/YESB")
    ledger.add(300, "Dining", date(2026, 11, 9), description="SWIGGY REFUND", is_debit=False)
    keep_fresh(ledger)
    async with ledger:
        (card,) = by_kind(await ledger.insights(), "Merchant")
        assert card["sentence"] == "5 Swiggy transactions in Nov, ₹1,015 in total."
        assert await ledger.ledger(card["link"]) == (5, 1015.0)

    fewer = Ledger()
    for day in range(1, 5):
        fewer.add(200, "Dining", date(2026, 11, day), description="SWIGGY ORDER")
    keep_fresh(fewer)
    async with fewer:
        assert by_kind(await fewer.insights(), "Merchant") == []


async def test_questions_only_when_parsel_ai_is_on():
    rows = lambda ledger: keep_fresh(ledger.add(2000, "Dining", date(2026, 10, 5)).add(5000, "Dining", date(2026, 11, 5)))
    async with rows(Ledger()) as off:
        (card,) = await off.insights()
        assert card["question"] is None
    async with rows(Ledger(preferences={"ai": {"enabled": True, "model": "qwen3.5:4b"}})) as on:
        (card,) = await on.insights()
        assert card["question"] == "What were my biggest Dining transactions in November 2026?"


async def test_month_without_transactions_is_none():
    async with keep_fresh(Ledger()) as ledger:
        assert await ledger.insights(month="2026-11") is None
