"""Check statement rows against the running balance (every format), and read PDF statements from any bank."""

from __future__ import annotations

import re
import sys
import textwrap
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Iterable, Optional

from tracker.bank_import.columns import (
    OPENING_BALANCE_LABELS,
    STATEMENT_END_MARKERS,
    _match_header,
    default_category,
    map_header_row,
    normalize_header,
)
from tracker.bank_import.errors import BankStatementParseError
from tracker.bank_import.pdf_common import (
    StatementRawRow,
    extract_pdf_text_pages,
    format_amount,
    infer_is_debit,
    parse_dmy_date,
    parse_mon_date,
    parse_money,
)

COLUMN_SLACK = 2  # layout text shifts a column by a character or two between pages
_DATE_TEXT = (
    r"\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})"
    r"|\d{1,2}[\s/-]+[A-Za-z]{3,9}[\s/-]+['’]?(?:\d{4}|\d{2})"
)
_DATE_RE = re.compile(_DATE_TEXT)
_FULL_DATE_RE = re.compile(rf"({_DATE_TEXT})(?!\d)")  # not a truncated `01/Jul/202`
# Without a header, a row starts with its date, optionally after a row number (Kotak's `#` column).
_ROW_START_RE = re.compile(rf"^\s*(?:\d{{1,5}}\s+)?({_DATE_TEXT})(?!\d)")
# An amount may run into a code at the end of its line: Axis prints the balance glued to the branch (`690.58310`).
_MONEY_RE = re.compile(
    r"(?<![\w.,])(?:₹|Rs\.?\s*|INR\s*)?(\d[\d,]*\.\d{2})(?:(?!\d)|(?=\d+\s*$))(?:\s?(cr|dr)\b)?",
    re.IGNORECASE,
)
_CHUNK_RE = re.compile(r"\S+(?: \S+)*")  # text between runs of 2+ spaces: one cell of layout text
_OPENING_RE = re.compile(
    "|".join(r"\W*".join(label.split()) for label in OPENING_BALANCE_LABELS), re.IGNORECASE
)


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


@dataclass
class _Money:
    start: int
    end: int
    text: str
    value: Decimal
    marker: str  # "cr" / "dr" / ""

    @property
    def signed(self) -> Decimal:
        return -self.value if self.marker == "dr" else self.value


@dataclass
class _PdfRow:
    date_text: str
    transaction_date: str
    amount: Decimal
    is_debit: Optional[bool]
    balance: _Money
    parts: list[tuple[int, str]] = field(default_factory=list)  # (layout line number, narration text)
    cells: list[str] = field(default_factory=list)  # narration cells on the date line
    anchor: Optional[int] = None  # where the row's date sits in the squashed plain text


def _money_tokens(line: str) -> list[_Money]:
    return [
        _Money(m.start(), m.end(), m.group(1), parse_money(m.group(1)), (m.group(2) or "").lower())
        for m in _MONEY_RE.finditer(line)
    ]


def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


@dataclass
class _Columns:
    """Where a header's columns sit in the layout text."""

    text: tuple[int, int]  # narration cells start in this span; amounts start after it
    date_start: int  # the transaction-date column


def _chunks(line: str) -> list[tuple[int, int, str]]:
    return [(c.start(), c.end(), c.group()) for c in _CHUNK_RE.finditer(line)]


def _stitch(top: list[tuple[int, int, str]], lower: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    """A two-line header as one: each lower cell joins the top cell it sits under (`Withdra` + `wal (Dr)`)."""
    cells = [list(cell) for cell in top]
    for start, end, text in lower:
        cell = next((c for c in cells if start < c[1] and end > c[0]), None)
        if cell:
            cell[0], cell[1], cell[2] = min(cell[0], start), max(cell[1], end), f"{cell[2]} {text}"
    return [(start, end, text) for start, end, text in cells]


def _columns(chunks: list[tuple[int, int, str]]) -> tuple[bool, Optional[_Columns]]:
    """
    (is a table header, its columns). Headers are often centred while narration is left-aligned
    under them, so the narration span runs from the previous header cell's end to halfway to the next.
    Halfway also absorbs pages whose columns drift a few characters from the header's page.
    """
    colmap = map_header_row([text for *_, text in chunks])
    if not colmap:
        return False, None
    idx = colmap.get("description")
    if idx is None:
        return True, None
    prev_end = chunks[idx - 1][1] if idx else 0
    next_start = chunks[idx + 1][0] if idx + 1 < len(chunks) else sys.maxsize
    return True, _Columns((prev_end, (chunks[idx][1] + next_start) // 2), chunks[colmap["date"]][0])


def _read_header(lines: list[str], idx: int) -> tuple[Optional[int], Optional[_Columns]]:
    """(index of the header's last line, or None when line idx starts no header; its columns)."""
    chunks = _chunks(lines[idx])
    is_header, columns = _columns(chunks)
    if is_header:
        return idx, columns
    if sum(_match_header(text) is not None for *_, text in chunks) < 2:
        return None, None
    below = next((n for n in range(idx + 1, len(lines)) if lines[n].strip()), None)
    if below is None:
        return None, None
    is_header, columns = _columns(_stitch(chunks, _chunks(lines[below])))
    return (below, columns) if is_header else (None, None)


def _is_placeholder(cell: str) -> bool:
    return not re.search(r"[A-Za-z0-9]", cell)


def _is_narration(cell: str) -> bool:
    """A cell that isn't a date, an amount or a placeholder."""
    return not _is_placeholder(cell) and not _DATE_RE.fullmatch(cell) and not _MONEY_RE.fullmatch(cell)


def _span_cells(line: str, span: tuple[int, int]) -> list[str]:
    """Cells starting in the span. Dates and amounts stay: inside the narration column they're narration."""
    return [text for start, _, text in _chunks(line) if span[0] <= start < span[1] and not _is_placeholder(text)]


def _free_text(line: str) -> str:
    """Narration of a line read without columns."""
    return " ".join(cell for *_, cell in _chunks(line) if _is_narration(cell))


def _row_date(line: str, columns: _Columns) -> Optional[re.Match[str]]:
    """The transaction date: the date under the date column, else the first one left of the narration."""
    found = [m for m in _FULL_DATE_RE.finditer(line) if m.start() < columns.text[0]]
    under = (m for m in found if m.start() >= columns.date_start - COLUMN_SLACK)
    return next(under, found[0] if found else None)


def _opening_balance(lines: list[str]) -> Optional[Decimal]:
    """The amount after an opening-balance label on its line, else in the next line under the label."""
    for idx, line in enumerate(lines):
        label = _OPENING_RE.search(line)
        if not label:
            continue
        after = [t for t in _money_tokens(line) if t.start >= label.end()]
        if after:
            return after[0].signed
        below = next((text for text in lines[idx + 1 :] if text.strip()), "")
        under = [t for t in _money_tokens(below) if t.start < label.end() and t.end > label.start()]
        if under:
            return under[0].signed
    return None


def parse_statement_pages(layout_pages: list[str], plain_pages: list[str]) -> ReconciledStatement:
    """
    Read statement rows from layout text (columns kept as spacing), checked against the running balance.

    A row is a line starting with a date that holds at least two amounts: the last is the balance,
    the last non-zero one before it the transaction amount. Narration comes from the header's
    description column, or from the whole line when no header is found (SBI prints none as text).
    Lines next to a row (no blank line between) are its wrapped narration.

    Layout text drifts, so a cell from a column right of the narration (ICICI's Location) can land
    inside its span. Cells seen right of the span on row lines are learned, and a date line's
    narration is cut at the last learned cell (never its first cell).
    """
    # Pages can sit at different indents (ICICI); a header's columns carry to pages that don't repeat it.
    lines = [line for page in layout_pages for line in (*textwrap.dedent(page).splitlines(), "")]
    rows: list[_PdfRow] = []
    loose: list[tuple[int, str, Optional[int], Optional[int]]] = []  # (line, text, row above, row below)
    block: list[tuple[int, str, Optional[int]]] = []  # contiguous lines: (line, text, row index or None)

    def flush() -> None:
        row_ids = [r for *_, r in block if r is not None]
        for pos, (line_no, text, row_id) in enumerate(block):
            if row_id is not None or not row_ids:
                continue
            above = [r for *_, r in block[:pos] if r is not None]
            below = [r for *_, r in block[pos + 1 :] if r is not None]
            upper = above[-1] if above else (row_ids[0] - 1 if row_ids[0] else None)
            loose.append((line_no, text, upper, below[0] if below else None))
        block.clear()

    columns: Optional[_Columns] = None
    learned: set[str] = set()  # cells right of the narration span on row lines (Location, Chq No)
    header_end = -1
    for line_no, line in enumerate(lines):
        if line_no <= header_end:
            continue
        if rows and any(marker in normalize_header(line) for marker in STATEMENT_END_MARKERS):
            break
        header_last, header_columns = _read_header(lines, line_no) if line.strip() else (None, None)
        if header_last is not None or not line.strip():
            flush()
            if header_last is not None:
                header_end, columns = header_last, header_columns
            continue
        start = _row_date(line, columns) if columns else _ROW_START_RE.match(line)
        tokens = _money_tokens(line)
        if start:
            tokens = [t for t in tokens if t.start >= (columns.text[1] if columns else start.end())]
        date_text = start.group(1) if start else ""
        iso = parse_dmy_date(date_text) or parse_mon_date(re.sub(r"[\s-]+", " ", date_text))
        amounts = [t for t in tokens[:-1] if t.value]
        if iso and amounts:
            cells = _span_cells(line, columns.text) if columns else []
            if columns:
                learned.update(filter(_is_narration, _span_cells(line, (columns.text[1], sys.maxsize))))
            text = " ".join(cells) if columns else _free_text(line[start.end() : tokens[0].start])
            amount = amounts[-1]
            rows.append(
                _PdfRow(
                    date_text=date_text,
                    transaction_date=iso,
                    amount=amount.value,
                    is_debit={"dr": True, "cr": False}.get(amount.marker),
                    balance=tokens[-1],
                    parts=[(line_no, text)] if text else [],
                    cells=cells,
                )
            )
            block.append((line_no, text, len(rows) - 1))
        elif not _money_tokens(line):  # summary and opening-balance lines aren't narration
            text = " ".join(_span_cells(line, columns.text)) if columns else _free_text(line)
            if text:
                block.append((line_no, text, None))
    flush()

    for row in rows:
        cut = next((i for i in range(len(row.cells) - 1, 0, -1) if row.cells[i] in learned), None)
        if cut is not None:
            row.parts[0] = (row.parts[0][0], " ".join(row.cells[:cut]))

    plain = _squash("\n".join(plain_pages))
    cursor = 0
    for row in rows:
        found = plain.find(_squash(row.date_text), cursor)
        if found < 0:
            continue
        row.anchor = cursor = found
        balance_at = plain.find(row.balance.text, cursor)
        cursor = balance_at if balance_at >= 0 else cursor

    # Layout text can't tell whose narration sits between two date lines: SBI and Kotak wrap below
    # the date, HDFC centres the narration on it. Plain text keeps each cell together, so it decides;
    # `claimed` moves past text already placed, so two rows with the same narration each get theirs.
    claimed = 0
    for line_no, text, upper, lower in loose:
        owner = upper if upper is not None else lower
        if upper is not None and lower is not None:
            above, below, needle = rows[upper].anchor, rows[lower].anchor, _squash(text)
            if above is not None and below is not None:
                at = plain.find(needle, max(above, claimed), below)
                if at < 0:
                    at = plain.find(needle, below)
                    owner = lower if at >= 0 else upper
                claimed = at + len(needle) if at >= 0 else claimed
        if owner is not None:
            rows[owner].parts.append((line_no, text))

    statement_lines = [
        StatementLine(
            source_row=idx + 1,
            transaction_date=row.transaction_date,
            description=" ".join(text for _, text in sorted(row.parts)),
            amount=row.amount,
            is_debit=row.is_debit,
            balance=row.balance.signed,
        )
        for idx, row in enumerate(rows)
    ]
    return reconcile(statement_lines, _opening_balance(lines))


def extract_statement_rows(content: bytes, password: Optional[str] = None) -> ReconciledStatement:
    """Decrypt (if needed) and read a PDF statement from any bank."""
    return parse_statement_pages(
        extract_pdf_text_pages(content, password, mode="layout"),
        extract_pdf_text_pages(content, password),
    )
