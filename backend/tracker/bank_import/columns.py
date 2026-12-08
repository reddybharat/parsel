"""Statement column headers shared by every bank: normalising, synonyms, header row, default categories."""

from __future__ import annotations

import difflib
import re
from typing import Optional, Sequence

from tracker.bank_import.errors import BankStatementParseError

HEADER_SCAN_MAX_ROWS = 60
FUZZY_CUTOFF = 0.85
_DROPPED_TOKENS = {"rs", "inr"}
_AMOUNT_SUFFIXES = {"amt", "amount"}
_VALUE_DATE = "value date"

HEADER_SYNONYMS: dict[str, tuple[str, ...]] = {
    "date": ("date", "txn date", "transaction date", "tran date", _VALUE_DATE),
    "description": (
        "narration", "description", "details", "particulars", "remarks",
        "transaction details", "transaction remarks",
    ),
    "debit": ("withdrawal", "withdrawals", "withdrawal dr", "debit", "debits", "dr"),
    "credit": ("deposit", "deposits", "deposit cr", "credit", "credits", "cr"),
    "amount": ("amount",),
    "direction": ("dr cr", "cr dr"),
    "balance": ("balance", "closing balance", "running balance", "available balance"),
}

# Normalised labels whose value (cell below, else to the right) is the balance before row 1.
OPENING_BALANCE_LABELS = ("opening balance", "balance b f", "brought forward")

# Normalised phrases that end a PDF statement's transaction table.
STATEMENT_END_MARKERS = ("end of statement", "statement summary")

DEFAULT_CATEGORY_RULES: tuple[tuple[str, str], ...] = (
    ("interest credit", "Other Income"),
    ("interest cr.", "Other Income"),
)


def normalize_header(value: object) -> str:
    """`Withdrawal Amount (INR )` -> `withdrawal`; a lone `Amount` stays `amount`."""
    tokens = [t for t in re.findall(r"[a-z0-9]+", str(value or "").lower()) if t not in _DROPPED_TOKENS]
    if len(tokens) > 1 and tokens[-1] in _AMOUNT_SUFFIXES:
        tokens.pop()
    return " ".join(tokens)


_SYNONYM_FIELD = {
    normalize_header(alias): field for field, aliases in HEADER_SYNONYMS.items() for alias in aliases
}


def _match_header(value: object) -> Optional[tuple[str, bool, str]]:
    """Return (field, exact, matched synonym) for a header cell, or None."""
    norm = normalize_header(value)
    if not norm:
        return None
    if norm in _SYNONYM_FIELD:
        return _SYNONYM_FIELD[norm], True, norm
    close = difflib.get_close_matches(norm, _SYNONYM_FIELD, n=1, cutoff=FUZZY_CUTOFF)
    return (_SYNONYM_FIELD[close[0]], False, close[0]) if close else None


def map_header_row(row: Sequence[object]) -> Optional[dict[str, int]]:
    """
    Map field -> 0-based column when the row is a statement header, else None.

    A header needs date + balance + (debit and credit, or amount). When two columns map to
    one field: an exact match beats a fuzzy one, then any date beats `value date`, then leftmost.
    """
    candidates: dict[str, list[tuple[bool, bool, int]]] = {}
    for col, value in enumerate(row):
        match = _match_header(value)
        if match:
            field, exact, synonym = match
            candidates.setdefault(field, []).append((not exact, synonym == _VALUE_DATE, col))
    # A `Dr / Cr` column right after Balance is the balance's sign (Kotak); another one is the amount's direction.
    markers = sorted(col for *_, col in candidates.pop("direction", []))
    colmap = {field: min(options)[2] for field, options in candidates.items()}
    has_split = "debit" in colmap and "credit" in colmap
    if "date" not in colmap or "balance" not in colmap or not (has_split or "amount" in colmap):
        return None
    if colmap["balance"] + 1 in markers:
        colmap["balance_sign"] = colmap["balance"] + 1
        markers.remove(colmap["balance_sign"])
    if has_split:
        colmap.pop("amount", None)
    elif markers:
        colmap["direction"] = markers[0]
    return colmap


def find_header(rows: Sequence[Sequence[object]]) -> tuple[int, dict[str, int]]:
    """Return (0-based row index, column map) of the first header row within the scan window."""
    for idx, row in enumerate(rows[:HEADER_SCAN_MAX_ROWS]):
        colmap = map_header_row(row)
        if colmap:
            return idx, colmap
    raise BankStatementParseError(
        "Couldn't find the statement's column headers (Date, Amount/Debit/Credit, Balance)."
    )


def default_category(description: str) -> str:
    lower = description.lower()
    return next((category for needle, category in DEFAULT_CATEGORY_RULES if needle in lower), "")
