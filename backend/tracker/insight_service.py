"""Insights for a month: fixed rules over SQL facts, no AI. Each card says what it is based on and
links to the ledger rows behind it; a card only shows when its numbers clear the minimums below."""

from __future__ import annotations

import calendar
import json
import re
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, select, text

from chat.ai_settings import get_ai_settings
from common.database import get_readonly_connection
from tracker.category_service import list_categories, merchant_key
from tracker.constants import (
    INVESTMENTS_CATEGORY,
    SELF_TRANSFER_CATEGORY,
    WALLET_TOP_UP_CATEGORY,
)
from tracker.models import Transaction
from tracker.services import _get_bank_freshness, transaction_text_search

MIN_CHANGE_INR = 1000
MIN_CHANGE_PCT = 20
MIN_AVG_DIFF_PCT = 15
MIN_MERCHANT_TXNS = 5
MIN_WINDOW_DAYS = 7
HISTORY_MONTHS = 3
# A trend card needs this many month-on-month rises in a row, each clearing MIN_CHANGE_INR and MIN_CHANGE_PCT.
STREAK_RISES = 3
# The "mostly one ₹X payment" note appears when one payment is at least this share of the rise.
ONE_PAYMENT_SHARE = 0.5
MAX_INSIGHTS = 5
# Budget-over cards always rank first, the data-incomplete card second; the rest rank by ₹ effect.
_BUDGET_RANK = 1e12
_DATA_RANK = 1e11

_SPEND_FILTER = """
  t.user_id = :user_id
  AND t.is_debit = TRUE
  AND t.category NOT IN (:investments_category, :self_transfer_category, :wallet_top_up_category)
  AND (NOT :filter_banks OR t.bank IN (SELECT value FROM json_each(:banks_json)))
"""

_SPEND_BY_CATEGORY_SQL = f"""
SELECT t.category AS category, SUM(t.amount) AS spend, COUNT(*) AS txns, MAX(t.amount) AS largest
FROM transactions t
WHERE {_SPEND_FILTER}
  AND t.transaction_date >= :start AND t.transaction_date <= :end
GROUP BY t.category
"""

_SPEND_BY_MONTH_SQL = f"""
SELECT strftime('%Y-%m-01', t.transaction_date) AS month, t.category AS category,
       SUM(t.amount) AS spend, COUNT(*) AS txns
FROM transactions t
WHERE {_SPEND_FILTER}
  AND t.transaction_date >= :start AND t.transaction_date <= :end
GROUP BY 1, 2
"""

_BANK_MONTHS_SQL = """
SELECT DISTINCT t.bank AS bank, strftime('%Y-%m-01', t.transaction_date) AS month
FROM transactions t
WHERE t.user_id = :user_id
  AND t.bank IS NOT NULL
  AND (NOT :filter_banks OR t.bank IN (SELECT value FROM json_each(:banks_json)))
  AND t.transaction_date >= :start AND t.transaction_date <= :end
"""

_ACTIVE_BANKS_SQL = """
SELECT ub.bank AS bank FROM user_banks ub WHERE ub.user_id = :user_id AND ub.is_active = 1
"""

_DESCRIPTIONS_SQL = f"""
SELECT t.description AS description
FROM transactions t
WHERE {_SPEND_FILTER}
  AND t.description IS NOT NULL
  AND t.transaction_date >= :start AND t.transaction_date <= :end
"""


@dataclass
class Insight:
    kind: str
    sentence: str
    basis: str
    score: float
    txn_count: int = 0
    link: dict[str, str] | None = None
    action: str = "ledger"
    question: str | None = None
    warn: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "sentence": self.sentence,
            "basis": self.basis,
            "txn_count": self.txn_count,
            "link": self.link,
            "action": self.action,
            "question": self.question,
            "warn": self.warn,
        }


def _inr(amount: float) -> str:
    digits = str(int(round(amount)))
    if len(digits) > 3:
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", digits[:-3])
        digits = f"{head},{digits[-3:]}"
    return f"₹{digits}"


def _add_months(month_start: date, delta: int) -> date:
    index = month_start.year * 12 + month_start.month - 1 + delta
    return date(index // 12, index % 12 + 1, 1)


def _month_end(month_start: date) -> date:
    return month_start.replace(day=calendar.monthrange(month_start.year, month_start.month)[1])


def _mon(month_start: date) -> str:
    return calendar.month_abbr[month_start.month]


def _month_year(month_start: date) -> str:
    return f"{calendar.month_name[month_start.month]} {month_start.year}"


def _day_mon(day: date) -> str:
    return f"{day.day} {_mon(day)}"


def _txns(count: int) -> str:
    return f"{count} transaction" if count == 1 else f"{count} transactions"


def _pct(current: float, previous: float) -> float:
    return (current - previous) / previous * 100.0


@dataclass
class _Month:
    """Everything the rules need for one month and bank selection."""

    user_id: uuid.UUID
    banks: list[str] | None
    month_start: date
    month_end: date
    prev_start: date
    today: date
    window_end: date
    prev_end: date
    data_through: date | None
    stale_banks: list[tuple[str, date]]
    history_complete: bool

    @property
    def full_window(self) -> bool:
        return self.window_end == self.month_end

    @property
    def comparable(self) -> bool:
        return (self.window_end - self.month_start).days + 1 >= MIN_WINDOW_DAYS

    @property
    def month_over(self) -> bool:
        return self.month_end < self.today

    @property
    def banks_label(self) -> str:
        return ", ".join(self.banks) if self.banks else "All banks"

    @property
    def link_bank(self) -> dict[str, str]:
        # shortcut: the ledger filters one bank at a time, so a multi-bank selection links without a bank
        # (counts can then include other banks' rows); give the ledger a multi-bank filter if that matters.
        return {"bank": self.banks[0]} if self.banks and len(self.banks) == 1 else {}

    def params(self, start: date, end: date) -> dict[str, Any]:
        return {
            "user_id": self.user_id,
            "start": start,
            "end": end,
            "filter_banks": self.banks is not None,
            "banks_json": json.dumps(self.banks or []),
            "investments_category": INVESTMENTS_CATEGORY,
            "self_transfer_category": SELF_TRANSFER_CATEGORY,
            "wallet_top_up_category": WALLET_TOP_UP_CATEGORY,
        }

    def window_label(self) -> str:
        if self.full_window:
            return f"{_mon(self.month_start)} vs {_mon(self.prev_start)}"
        return f"1–{_day_mon(self.window_end)} vs 1–{_day_mon(self.prev_end)}"


async def _rows(sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    async with get_readonly_connection() as session:
        return [dict(row) for row in (await session.execute(text(sql), params)).mappings().all()]


async def _load_month(user_id: uuid.UUID, month_start: date, banks: list[str] | None, today: date) -> _Month:
    month_end = _month_end(month_start)
    prev_start = _add_months(month_start, -1)
    history_start = _add_months(month_start, -HISTORY_MONTHS)
    probe = _Month(user_id, banks, month_start, month_end, prev_start, today, month_end, month_end, None, [], False)
    bank_months = await _rows(_BANK_MONTHS_SQL, probe.params(history_start, month_end))
    months_by_bank: dict[str, set[str]] = {}
    for row in bank_months:
        months_by_bank.setdefault(str(row["bank"]), set()).add(str(row["month"]))

    # Active banks that had activity last month must have data up to the comparison day, or the comparison
    # is unfair. A bank switched off in Settings never holds comparisons back.
    active = {str(row["bank"]) for row in await _rows(_ACTIVE_BANKS_SQL, {"user_id": user_id})}
    months_by_bank = {bank: months for bank, months in months_by_bank.items() if bank in active}
    included = [bank for bank, months in months_by_bank.items() if prev_start.isoformat() in months]
    if not included:
        included = [bank for bank, months in months_by_bank.items() if month_start.isoformat() in months]
    last_dates = {
        row["bank"]: row["last_transaction_date"]
        for row in await _get_bank_freshness(user_id=user_id)
        if row["last_transaction_date"] is not None
    }
    included_last = {bank: date.fromisoformat(str(last_dates[bank])) for bank in included if bank in last_dates}
    data_through = min(included_last.values()) if included_last else None

    limit = min(month_end, today)
    window_end = min(limit, data_through) if data_through else limit
    stale = sorted(
        ((bank, last) for bank, last in included_last.items() if last < limit),
        key=lambda item: (item[1], item[0]),
    )
    prev_month_end = _month_end(prev_start)
    if window_end >= month_end:
        window_end, prev_end = month_end, prev_month_end
    else:
        prev_end = min(prev_start.replace(day=min(window_end.day, prev_month_end.day)), prev_month_end)

    history = [_add_months(month_start, -k).isoformat() for k in range(1, HISTORY_MONTHS + 1)]
    history_complete = bool(included) and all(
        all(month in months_by_bank.get(bank, set()) for month in history) for bank in included
    )
    return _Month(
        user_id, banks, month_start, month_end, prev_start, today, window_end, prev_end,
        data_through, stale, history_complete,
    )


def _ask(m: _Month, template: str, **values: str) -> str:
    return template.format(month=_month_year(m.month_start), **values)


async def _category_change(m: _Month) -> list[Insight]:
    if not m.comparable:
        return []
    current = {r["category"]: r for r in await _rows(_SPEND_BY_CATEGORY_SQL, m.params(m.month_start, m.window_end))}
    previous = {r["category"]: r for r in await _rows(_SPEND_BY_CATEGORY_SQL, m.params(m.prev_start, m.prev_end))}
    best: tuple[float, str] | None = None
    for category, row in current.items():
        spend = float(row["spend"] or 0)
        prev = float(previous.get(category, {}).get("spend") or 0)
        delta = spend - prev
        if abs(delta) < MIN_CHANGE_INR or (prev > 0 and abs(_pct(spend, prev)) < MIN_CHANGE_PCT):
            continue
        if best is None or abs(delta) > best[0]:
            best = (abs(delta), category)
    if best is None:
        return []

    category = best[1]
    row = current[category]
    spend = float(row["spend"] or 0)
    prev = float(previous.get(category, {}).get("spend") or 0)
    cur_label = f"in {_mon(m.month_start)}" if m.full_window else f"by {_day_mon(m.window_end)}"
    prev_label = f"in {_mon(m.prev_start)}" if m.full_window else f"by {_day_mon(m.prev_end)}"
    if prev <= 0:
        sentence = f"{category} {_inr(spend)} {cur_label}, with no {category} spend {prev_label}."
    else:
        change = _pct(spend, prev)
        direction = "up" if change >= 0 else "down"
        sentence = f"{category} {_inr(spend)} {cur_label}, {direction} {abs(round(change))}% from {_inr(prev)} {prev_label}"
        largest = float(row["largest"] or 0)
        if row["txns"] > 1 and spend > prev and largest >= ONE_PAYMENT_SHARE * (spend - prev):
            sentence += f", mostly one {_inr(largest)} payment"
        sentence += "."
    basis = f"{m.banks_label} · {_txns(row['txns'])} · {m.window_label()}"
    if m.stale_banks and not m.full_window:
        basis += f" · {m.stale_banks[0][0]} data ends {_day_mon(m.stale_banks[0][1])}"
    return [
        Insight(
            kind="Change",
            sentence=sentence,
            basis=basis,
            score=best[0],
            txn_count=int(row["txns"]),
            link={"category": category, "start": m.month_start.isoformat(), "end": m.window_end.isoformat(),
                  "direction": "debit", **m.link_bank},
            question=_ask(m, "What were my biggest {category} transactions in {month}?", category=category),
        )
    ]


async def _budget_over(m: _Month) -> list[Insight]:
    if m.banks is not None:
        return []
    limits = {c.name: float(c.monthly_limit) for c in await list_categories(m.user_id) if c.monthly_limit}
    if not limits:
        return []
    rows = await _rows(_SPEND_BY_CATEGORY_SQL, m.params(m.month_start, m.month_end))
    so_far = "" if m.month_over and not m.stale_banks else " so far"
    cards = []
    for row in rows:
        limit = limits.get(row["category"])
        spend = float(row["spend"] or 0)
        if not limit or spend <= limit:
            continue
        category = row["category"]
        cards.append(
            Insight(
                kind="Budget",
                warn=True,
                sentence=f"{category} is {_inr(spend - limit)} over its {_inr(limit)} budget{so_far}.",
                basis=f"All banks · {_txns(row['txns'])} · 1–{_day_mon(min(m.today, m.month_end))}",
                score=_BUDGET_RANK + spend - limit,
                txn_count=int(row["txns"]),
                link={"category": category, "start": m.month_start.isoformat(), "end": m.month_end.isoformat(),
                      "direction": "debit"},
                question=_ask(m, "What were my biggest {category} transactions in {month}?", category=category),
            )
        )
    return cards


async def _history(m: _Month) -> dict[str, dict[str, tuple[float, int]]]:
    """month iso -> category -> (spend, txns) for the focus month and the HISTORY_MONTHS before it."""
    rows = await _rows(_SPEND_BY_MONTH_SQL, m.params(_add_months(m.month_start, -HISTORY_MONTHS), m.month_end))
    by_month: dict[str, dict[str, tuple[float, int]]] = {}
    for row in rows:
        by_month.setdefault(str(row["month"]), {})[row["category"]] = (float(row["spend"] or 0), int(row["txns"]))
    return by_month


def _months_back(m: _Month) -> list[date]:
    return [_add_months(m.month_start, -k) for k in range(HISTORY_MONTHS, -1, -1)]


def _vs_average(m: _Month, by_month: dict[str, dict[str, tuple[float, int]]]) -> list[Insight]:
    months = _months_back(m)
    totals = [sum(spend for spend, _ in by_month.get(month.isoformat(), {}).values()) for month in months]
    *past, current = totals
    average = sum(past) / len(past)
    if average <= 0 or current <= 0:
        return []
    change = _pct(current, average)
    if abs(change) < MIN_AVG_DIFF_PCT:
        return []
    txns = sum(n for _, n in by_month.get(m.month_start.isoformat(), {}).values())
    span = f"{_mon(months[0])}–{_mon(months[-2])}"
    direction = "above" if change > 0 else "below"
    return [
        Insight(
            kind="vs average",
            sentence=f"{_inr(current)} spent in {_mon(m.month_start)}, {abs(round(change))}% {direction} "
            f"your {span} average of {_inr(average)}.",
            basis=f"{m.banks_label} · {_txns(txns)} in {_mon(m.month_start)} · "
            "spending leaves out investments and transfers",
            score=abs(current - average),
            txn_count=txns,
            link={"start": m.month_start.isoformat(), "end": m.month_end.isoformat(), "direction": "debit",
                  **m.link_bank},
            question=_ask(m, "Which categories changed most in {month}?"),
        )
    ]


def _trend(m: _Month, by_month: dict[str, dict[str, tuple[float, int]]]) -> list[Insight]:
    months = _months_back(m)[-(STREAK_RISES + 1):]
    best: tuple[float, str, list[float], int] | None = None
    categories = by_month.get(m.month_start.isoformat(), {})
    for category in categories:
        series = [by_month.get(month.isoformat(), {}).get(category, (0.0, 0)) for month in months]
        spends = [spend for spend, _ in series]
        rises = zip(spends, spends[1:])
        if not all(prev > 0 and cur - prev >= MIN_CHANGE_INR and _pct(cur, prev) >= MIN_CHANGE_PCT for prev, cur in rises):
            continue
        rise = spends[-1] - spends[0]
        if best is None or rise > best[0]:
            best = (rise, category, spends, sum(n for _, n in series))
    if best is None:
        return []
    rise, category, spends, txns = best
    return [
        Insight(
            kind="Trend",
            sentence=f"{category} rose {STREAK_RISES} months in a row: {' → '.join(_inr(s) for s in spends)}.",
            basis=f"{m.banks_label} · {_txns(txns)} · {_mon(months[0])}–{_mon(months[-1])} · "
            f"each rise at least {_inr(MIN_CHANGE_INR)} and {MIN_CHANGE_PCT}%",
            score=rise,
            txn_count=txns,
            link={"category": category, "start": months[0].isoformat(), "end": m.month_end.isoformat(),
                  "direction": "debit", **m.link_bank},
            question=_ask(m, "What drove {category} up from {start} to {month}?", category=category,
                          start=_month_year(months[0])),
        )
    ]


async def _top_merchant(m: _Month) -> list[Insight]:
    rows = await _rows(_DESCRIPTIONS_SQL, m.params(m.month_start, m.month_end))
    counts: dict[str, int] = {}
    for row in rows:
        tokens = merchant_key(str(row["description"])).split()
        if tokens:
            counts[tokens[0]] = counts.get(tokens[0], 0) + 1
    if not counts:
        return []
    term = max(counts, key=lambda token: (counts[token], token))
    if counts[term] < MIN_MERCHANT_TXNS:
        return []

    # Counted with the ledger's own search so the See them link shows exactly these rows.
    stmt = select(func.count(), func.coalesce(func.sum(Transaction.amount), 0)).where(
        Transaction.user_id == m.user_id,
        Transaction.is_debit.is_(True),
        Transaction.transaction_date >= m.month_start,
        Transaction.transaction_date <= m.month_end,
        transaction_text_search(term),
    )
    if m.link_bank:
        stmt = stmt.where(Transaction.bank == m.link_bank["bank"])
    elif m.banks:
        stmt = stmt.where(Transaction.bank.in_(m.banks))
    async with get_readonly_connection() as session:
        txns, total = (await session.execute(stmt)).one()
    if txns < MIN_MERCHANT_TXNS:
        return []
    name = term.title()
    when = f"in {_mon(m.month_start)}" if m.month_over else f"so far in {_mon(m.month_start)}"
    return [
        Insight(
            kind="Merchant",
            sentence=f"{txns} {name} transactions {when}, {_inr(float(total))} in total.",
            basis=f"{m.banks_label} · {_txns(txns)} · search “{term}” · 1–{_day_mon(m.month_end)}",
            score=float(total),
            txn_count=int(txns),
            link={"q": term, "start": m.month_start.isoformat(), "end": m.month_end.isoformat(),
                  "direction": "debit", **m.link_bank},
            question=_ask(m, "How much did I spend at {name} each month in {year}?", name=name,
                          year=str(m.month_start.year)),
        )
    ]


def _data_incomplete(m: _Month) -> list[Insight]:
    # Only the banks whose data stops too early for even a MIN_WINDOW_DAYS comparison.
    cutoff = m.month_start + timedelta(days=MIN_WINDOW_DAYS - 1)
    blocking = [(bank, last) for bank, last in m.stale_banks if last < cutoff]
    if m.comparable or not blocking:
        return []
    names = [bank for bank, _ in blocking]
    ends = blocking[0][1]
    month_name = calendar.month_name[m.month_start.month]
    prev_name = calendar.month_name[m.prev_start.month]
    if len(names) == 1:
        sentence = (f"{names[0]} data ends {_day_mon(ends)}. Import its {month_name} statement to compare "
                    f"{month_name} with {prev_name}.")
    else:
        sentence = (f"{', '.join(names)} data ends {_day_mon(ends)}. Import their {month_name} statements to "
                    f"compare {month_name} with {prev_name}.")
    return [
        Insight(
            kind="Data",
            sentence=sentence,
            basis=" · ".join(f"{bank} to {_day_mon(last)}" for bank, last in sorted(m.stale_banks, key=lambda b: b[0])),
            score=_DATA_RANK,
            action="import",
        )
    ]


async def _has_transactions(m: _Month) -> bool:
    sql = """
    SELECT 1 FROM transactions t
    WHERE t.user_id = :user_id
      AND (NOT :filter_banks OR t.bank IN (SELECT value FROM json_each(:banks_json)))
      AND t.transaction_date >= :start AND t.transaction_date <= :end
    LIMIT 1
    """
    return bool(await _rows(sql, m.params(m.month_start, m.month_end)))


async def get_monthly_insight(
    user_id: uuid.UUID,
    month: str,
    banks: list[str] | None = None,
    today: date | None = None,
) -> dict[str, Any] | None:
    """Insights for a "YYYY-MM" month and bank selection, or None when the month has no transactions."""
    m = await _load_month(user_id, date.fromisoformat(f"{month}-01"), banks, today or date.today())
    if not await _has_transactions(m):
        return None

    cards = [
        *await _budget_over(m),
        *_data_incomplete(m),
        *await _category_change(m),
        *await _top_merchant(m),
    ]
    if m.month_over and m.full_window and m.history_complete:
        by_month = await _history(m)
        cards += [*_vs_average(m, by_month), *_trend(m, by_month)]

    cards.sort(key=lambda card: card.score, reverse=True)
    cards = cards[:MAX_INSIGHTS]
    ai_on = (await get_ai_settings(user_id)).enabled
    if not ai_on:
        for card in cards:
            card.question = None
    return {"insights": [card.to_dict() for card in cards]}
