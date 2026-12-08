"""Excel/CSV statement reading for bulk import preview: any bank, via the shared column headers."""

from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Optional, Sequence

import msoffcrypto
import openpyxl

from tracker.bank_import.columns import OPENING_BALANCE_LABELS, find_header, normalize_header
from tracker.bank_import.errors import (
    BankStatementParseError,
    BankStatementPasswordError,
)
from tracker.bank_import.pdf_common import parse_mon_date, parse_money
from tracker.bank_import.statement import ReconciledStatement, StatementLine, reconcile

# OLE compound-file magic (password-protected Office wrappers).
_OLE_CFB_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"

_ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_DR_CR_SUFFIX_RE = re.compile(r"\s*(?<![a-z])(cr|dr)\.?$", re.IGNORECASE)


def decrypt_office_file(content: bytes, password: Optional[str]) -> bytes:
    """
    Return workbook bytes, decrypting when Office encryption is present.

    Unencrypted files (plain .xlsx zip, etc.) are returned unchanged.
    """
    if not content.startswith(_OLE_CFB_MAGIC):
        return content

    try:
        office = msoffcrypto.OfficeFile(io.BytesIO(content))
    except Exception as exc:
        raise BankStatementParseError(
            "Could not open Excel file. Ensure it is a valid .xlsx statement."
        ) from exc

    if not office.is_encrypted():
        return content

    if not (password or "").strip():
        raise BankStatementPasswordError("Password required to open this file.")

    try:
        decrypted = io.BytesIO()
        office.load_key(password=password.strip())
        office.decrypt(decrypted)
        return decrypted.getvalue()
    except Exception as exc:
        raise BankStatementPasswordError("Incorrect password.") from exc


def read_csv_rows(content: bytes) -> list[tuple[str, ...]]:
    """Return a bank CSV as rows of cell text, the same shape the Excel mapper reads."""
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise BankStatementParseError("CSV file must be UTF-8 encoded.") from exc
    return [tuple(row) for row in csv.reader(io.StringIO(text))]


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    text = str(value).strip()
    text = re.sub(r"\s+", " ", text.replace("\r", " ").replace("\n", " "))
    return text.strip()


def _to_iso_date(value: object) -> str:
    """Normalize SBI date cells to YYYY-MM-DD for DatePicker / preview validation."""
    if value is None or value == "":
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # Excel serial date (common when the cell is numeric + date-formatted).
        from openpyxl.utils.datetime import from_excel

        converted = from_excel(value)
        if isinstance(converted, datetime):
            return converted.date().isoformat()
        if isinstance(converted, date):
            return converted.isoformat()
        return ""

    text = _cell_text(value)
    if not text:
        return ""

    # Already ISO.
    if len(text) >= 10 and text[4] == "-" and text[7] == "-":
        try:
            return date.fromisoformat(text[:10]).isoformat()
        except ValueError:
            pass

    for sep in ("/", "-", "."):
        if sep not in text:
            continue
        parts = text.split(" ", 1)[0].split(sep)  # drop a time after the date (Kotak CSV)
        if len(parts) != 3:
            continue
        try:
            p1, p2, p3 = (int(p) for p in parts)
        except ValueError:
            continue
        # YYYY-MM-DD / YYYY/MM/DD
        if p1 >= 1000:
            year, month, day = p1, p2, p3
        else:
            # SBI statements use DD/MM/YYYY (India).
            day, month, year = p1, p2, p3
            if year < 100:
                year = 2000 + year if year <= 68 else 1900 + year
        try:
            return date(year, month, day).isoformat()
        except ValueError:
            continue
    return text


def _cell_money(value: object) -> tuple[Optional[Decimal], str]:
    """Money in a cell -> (amount, "cr" / "dr" / ""); (None, "") when blank or not a number."""
    if value is None or isinstance(value, bool):
        return None, ""
    if isinstance(value, (int, float, Decimal)):
        return Decimal(str(value)), ""
    text = _cell_text(value)
    suffix = _DR_CR_SUFFIX_RE.search(text)
    if suffix:
        text = text[: suffix.start()]
    try:
        return parse_money(text), suffix.group(1).lower() if suffix else ""
    except ValueError:
        return None, ""


def _cell_balance(value: object) -> Optional[Decimal]:
    amount, suffix = _cell_money(value)
    return -amount if amount is not None and suffix == "dr" else amount


def _find_opening_balance(cells: Sequence[Sequence[object]]) -> Optional[Decimal]:
    """Opening balance from a label anywhere in the sheet (SBI puts it in the summary below the table)."""
    for r, row in enumerate(cells):
        for c, value in enumerate(row):
            if not any(label in normalize_header(value) for label in OPENING_BALANCE_LABELS):
                continue
            for rr, cc in ((r + 1, c), (r, c + 1)):
                if rr < len(cells) and cc < len(cells[rr]):
                    balance = _cell_balance(cells[rr][cc])
                    if balance is not None:
                        return balance
    return None


def read_excel_cells(content: bytes, password: Optional[str] = None) -> list[tuple[object, ...]]:
    """Decrypt (if needed) and return the first sheet's cell values, row by row."""
    workbook_bytes = decrypt_office_file(content, password)
    try:
        wb = openpyxl.load_workbook(io.BytesIO(workbook_bytes), data_only=True, read_only=True)
    except Exception as exc:
        raise BankStatementParseError(
            "Could not read Excel file. Ensure it is a valid .xlsx statement."
        ) from exc
    try:
        ws = wb[wb.sheetnames[0]]
        ws.reset_dimensions()  # some banks (Slice) write a wrong sheet size, which hides every row past it
        return [tuple(row) for row in ws.iter_rows(values_only=True)]
    finally:
        wb.close()


def map_statement_cells(cells: Sequence[Sequence[object]]) -> ReconciledStatement:
    """
    Turn statement cells (Excel rows or CSV rows) into import rows checked against the balance.

    Rows without a parseable date are skipped, never appended to the previous row.
    """
    header_idx, colmap = find_header(cells)

    def cell(row: Sequence[object], field: str) -> object:
        idx = colmap.get(field)
        return row[idx] if idx is not None and idx < len(row) else None

    lines: list[StatementLine] = []
    for row_idx in range(header_idx + 1, len(cells)):
        row = cells[row_idx]
        txn_date = _to_iso_date(cell(row, "date"))
        if not _ISO_DATE_RE.fullmatch(txn_date):
            txn_date = parse_mon_date(txn_date) or ""
        if not txn_date:
            continue
        if "amount" in colmap:
            amount, marker = _cell_money(cell(row, "amount"))
            marker = _cell_text(cell(row, "direction")).lower().rstrip(".") or marker
            is_debit = {"dr": True, "cr": False}.get(marker)
        else:
            debit = _cell_money(cell(row, "debit"))[0] or Decimal(0)
            credit = _cell_money(cell(row, "credit"))[0] or Decimal(0)
            if bool(debit) == bool(credit):
                # No money, or both sides filled: skipped, and the next row's balance check flags the gap.
                continue
            amount, is_debit = (debit, True) if debit else (credit, False)
        if not amount:
            continue
        balance = _cell_balance(cell(row, "balance"))
        if balance is not None and _cell_text(cell(row, "balance_sign")).lower().rstrip(".") == "dr":
            balance = -balance
        lines.append(
            StatementLine(
                source_row=row_idx + 1,
                transaction_date=txn_date,
                description=_cell_text(cell(row, "description")),
                amount=amount,
                is_debit=is_debit,
                balance=balance,
            )
        )
    return reconcile(lines, _find_opening_balance(cells))
