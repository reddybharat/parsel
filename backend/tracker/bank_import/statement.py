"""Check statement rows against the running balance (shared by every statement format)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Iterable, Optional

from tracker.bank_import.columns import default_category
from tracker.bank_import.errors import BankStatementParseError
from tracker.bank_import.pdf_common import StatementRawRow, format_amount, infer_is_debit


@dataclass
class StatementLine:
    source_row: int
    transaction_date: str
    description: str
    amount: Decimal
    is_debit: Optional[bool]  # None: no column says, the balance decides
    balance: Optional[Decimal]


@dataclass
class ReconciledStatement:
    rows: list[StatementRawRow]
    reconciled_row_count: int
    checkable_row_count: int


def _direction(prev: Decimal, line: StatementLine) -> Optional[bool]:
    """The direction that takes prev to the line's balance, or None when nothing does."""
    try:
        inferred = infer_is_debit(prev, line.amount, line.balance)
    except ValueError:
        return None
    if line.is_debit is not None and line.is_debit != inferred:
        return None
    return inferred


def _walk(order: Iterable[int], lines: list[StatementLine], opening: Optional[Decimal]) -> dict[int, Optional[bool]]:
    """Check lines in chronological order: index -> reconciled direction (None = mismatch); unchecked lines absent."""
    results: dict[int, Optional[bool]] = {}
    prev = opening
    for idx in order:
        line = lines[idx]
        if prev is not None and line.balance is not None:
            results[idx] = _direction(prev, line)
        prev = line.balance
    return results


def reconcile(lines: list[StatementLine], opening: Optional[Decimal]) -> ReconciledStatement:
    """
    Try the file as oldest-first and as newest-first; keep the order where more rows reconcile
    (a tie keeps oldest-first). Rows that don't reconcile get is_debit="" so the review flags them.
    Row 1 is only checkable when the statement gives an opening balance.
    """
    if not lines:
        raise BankStatementParseError("No transactions found in the statement.")
    count = len(lines)
    walks = (_walk(range(count), lines, opening), _walk(range(count - 1, -1, -1), lines, opening))
    best = max(walks, key=lambda walk: sum(d is not None for d in walk.values()))
    reconciled = sum(d is not None for d in best.values())
    if best and not reconciled:
        raise BankStatementParseError(
            "Couldn't read this statement's layout: no row matches its running balance."
        )

    rows = []
    for idx, line in enumerate(lines):
        direction = best[idx] if idx in best else line.is_debit
        rows.append(
            StatementRawRow(
                source_row=line.source_row,
                transaction_date=line.transaction_date,
                description=line.description,
                amount=format_amount(line.amount),
                is_debit="" if direction is None else ("true" if direction else "false"),
                category=default_category(line.description),
            )
        )
    return ReconciledStatement(rows, reconciled, len(best))
