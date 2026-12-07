"""HDFC savings PDF statement row extraction for bulk import preview."""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Optional

from tracker.bank_import.errors import BankStatementParseError
from tracker.bank_import.pdf_common import (
    StatementRawRow,
    extract_pdf_text_pages,
    format_amount,
    parse_dmy_date,
    parse_money,
)

HDFC_NARRATION_WIDTH = 40
HDFC_MAX_ROW_LINES = 8

_DATE_START = re.compile(r"^\d{2}/\d{2}/\d{4}\b")
_ROW = re.compile(
    r"^(\d{2}/\d{2}/\d{4})\s+(.*?)\s+\d{2}/\d{2}/\d{4}"
    r"\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+[\d,]+\.\d{2}$"
)
_END_MARKER = "end of statement"


def _join(lines: list[str]) -> str:
    # shortcut: if the last narration chunk is exactly 40 chars, the ref gets glued onto it.
    out = lines[0]
    for prev, line in zip(lines, lines[1:]):
        out += ("" if len(prev) == HDFC_NARRATION_WIDTH else " ") + line
    return out


def parse_hdfc_statement_text(text: str) -> list[StatementRawRow]:
    """Parse HDFC savings statement plain text into raw import rows."""
    rows: list[StatementRawRow] = []
    buffer: list[str] = []

    def stuck_row() -> StatementRawRow:
        joined = _join(buffer)
        return StatementRawRow(
            source_row=len(rows) + 1,
            transaction_date=parse_dmy_date(buffer[0][:10]) or "",
            description=re.sub(r"\s+", " ", joined).strip(),
            amount="",
            is_debit="",
        )

    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        if _END_MARKER in line.lower():
            break
        if not buffer:
            if not _DATE_START.match(line):
                continue
        buffer.append(line)

        match = _ROW.match(_join(buffer))
        if match:
            date_text, narration, withdrawal_text, deposit_text = match.groups()
            withdrawal, deposit = parse_money(withdrawal_text), parse_money(deposit_text)
            if withdrawal > 0 and deposit == 0:
                amount, is_debit = withdrawal, "true"
            elif deposit > 0 and withdrawal == 0:
                amount, is_debit = deposit, "false"
            else:
                amount, is_debit = max(withdrawal, deposit), ""
            rows.append(
                StatementRawRow(
                    source_row=len(rows) + 1,
                    transaction_date=parse_dmy_date(date_text) or "",
                    description=re.sub(r"\s+", " ", narration).strip(),
                    amount=format_amount(amount),
                    is_debit=is_debit,
                )
            )
            buffer = []
        elif len(buffer) > HDFC_MAX_ROW_LINES:
            rows.append(stuck_row())
            buffer = []

    if not rows:
        raise BankStatementParseError(
            "Could not find HDFC transactions "
            "(expected dated rows ending in withdrawal, deposit and balance)."
        )
    return rows


def extract_hdfc_pdf_rows(
    content: bytes,
    password: Optional[str] = None,
) -> list[StatementRawRow]:
    """Decrypt (if needed) and extract transaction rows from an HDFC PDF statement."""
    pages = extract_pdf_text_pages(content, password)
    return parse_hdfc_statement_text("\n".join(pages))
