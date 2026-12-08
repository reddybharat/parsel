"""Transaction CSV/Excel import preview and reviewed commit."""

from datetime import date
from io import BytesIO
from unittest.mock import AsyncMock, patch
import uuid

import openpyxl
import pytest
from fastapi.testclient import TestClient

import os

os.environ.setdefault("JWT_SECRET", "test-secret-key-for-pytest-only!!")

from auth.deps import get_current_user
from auth.models import User
from auth.security import create_access_token
from main import app
from tracker.bank_import.errors import BankStatementParseError
from tracker.bank_import.columns import map_header_row
from tracker.bank_import.sbi import (
    BankStatementPasswordError,
    map_statement_cells,
    read_excel_cells,
)
from tracker.schemas import (
    ImportPreviewResponse,
    ImportPreviewRow,
    ReviewedImportRequest,
    ReviewedImportRow,
    ReviewedImportResponse,
)
from tracker.services import import_reviewed_transactions, preview_transactions_import

client = TestClient(app)

pytestmark = pytest.mark.anyio

ALICE_ID = uuid.UUID("11111111-1111-1111-1111-111111111111")


@pytest.fixture(autouse=True)
def _no_existing_duplicates():
    """Preview/commit tests default to an empty ledger unless they opt into duplicates."""
    with patch(
        "tracker.services._load_existing_duplicate_keys",
        new=AsyncMock(return_value=set()),
    ):
        yield


@pytest.fixture(autouse=True)
def _no_category_history(monkeypatch):
    """Statement previews default to no ledger history and no Groq, so categories stay blank."""
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with patch(
        "tracker.category_service._load_history",
        new=AsyncMock(return_value=[]),
    ):
        yield


@pytest.fixture(autouse=True)
def _all_banks_active():
    """Treat every catalog bank as an active profile bank for import tests."""
    with patch(
        "tracker.bank_service.list_active_bank_names",
        new=AsyncMock(return_value=["SBI", "Kotak", "Slice", "HDFC"]),
    ):
        yield


def _user() -> User:
    return User(
        id=ALICE_ID,
        username="alice",
        email="alice@example.com",
        password_hash="x",
        first_name=None,
        last_name=None,
        preferences={"theme": "light"},
        is_active=True,
        version_no=0,
    )


def _auth_headers() -> dict[str, str]:
    user = _user()
    token = create_access_token(
        user_id=user.id,
        email=user.email,
        username=user.username,
    )

    async def override_current_user():
        return user

    app.dependency_overrides[get_current_user] = override_current_user
    return {"Authorization": f"Bearer {token}"}


def _sbi_xlsx_bytes() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Account holder"])
    ws.append(["Statement From  :  01-03-2026  to  29-07-2026"])
    ws.append(["Date", "Details", "Ref No/Cheque No", "Debit", "Credit", "Balance"])
    ws.append(["05/03/2026", "DIRECT DR EMI", "", "1500.00", "", "178167.47"])
    ws.append(["09/03/2026", "UPI CREDIT", "", "", "30000.00", "208167.47"])
    ws.append([])
    ws.append(["Statement Summary : 01-03-2026  To  29-07-2026"])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def test_preview_routes_bank_csv_through_statement_mapper():
    csv_bytes = _bank_csv(
        '"1","01-03-2026 10:00:00","SALARY","1,000.00","CR","1,500.00","CR"',
        '"2","02-03-2026 09:30:00","UPI-SHOP","2,000.00","DR","500.00","DR"',
    )
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            csv_bytes,
            user_id=ALICE_ID,
            bank="Kotak",
            filename="statement.csv",
        )

    assert preview.file_errors == []
    assert [row.source_row for row in preview.rows] == [4, 5]
    assert [row.transaction_date for row in preview.rows] == ["2026-03-01", "2026-03-02"]
    assert [row.is_debit for row in preview.rows] == ["false", "true"]
    assert [row.amount for row in preview.rows] == ["1000.00", "2000.00"]
    assert all(row.bank == "Kotak" for row in preview.rows)
    # No opening balance, so only row 2 is checked against the balance.
    assert (preview.reconciled_row_count, preview.checkable_row_count) == (1, 1)


async def test_preview_rejects_csv_without_statement_headers():
    preview = await preview_transactions_import(
        b"transaction_date,category,amount,is_debit\n2026-03-01,Grocery,100,true\n",
        user_id=ALICE_ID,
        bank="SBI",
        filename="rows.csv",
    )
    assert preview.rows == []
    assert "column headers" in preview.file_errors[0]


def test_import_preview_endpoint_returns_rows():
    headers = _auth_headers()
    csv_bytes = (
        b"transaction_date,category,amount,is_debit\n"
        b"2026-03-01,Grocery,100,true\n"
        b"2026-03-02,Pet Care,50,true\n"
    )

    preview = ImportPreviewResponse(
        rows=[
            ImportPreviewRow(
                source_row=2,
                transaction_date="2026-03-01",
                category="Grocery",
                amount="100",
                is_debit="true",
                bank="SBI",
                issues=[],
                is_ready=True,
                category_is_new=False,
            )
        ],
        new_categories=["Pet Care"],
        valid_row_count=1,
    )

    with patch(
        "tracker.router.transactions.preview_transactions_import",
        new=AsyncMock(return_value=preview),
    ):
        response = client.post(
            "/transactions/import/preview",
            headers=headers,
            data={"bank": "SBI"},
            files={"file": ("rows.csv", csv_bytes, "text/csv")},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["valid_row_count"] == 1
    assert body["new_categories"] == ["Pet Care"]
    assert len(body["rows"]) == 1


async def test_reviewed_import_inserts_selected_rows():
    payload = ReviewedImportRequest(
        rows=[
            ReviewedImportRow(
                source_row=2,
                amount=100,
                category="Grocery",
                bank="SBI",
                transaction_date=date(2026, 3, 1),
                is_debit=True,
            )
        ],
        approved_new_categories=[],
    )

    with patch(
        "tracker.services.resolve_category_name",
        new=AsyncMock(return_value="Grocery"),
    ), patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"grocery": "Grocery"}),
    ), patch("tracker.services.get_connection") as mock_conn:
        session = AsyncMock()
        mock_conn.return_value.__aenter__.return_value = session
        result = await import_reviewed_transactions(payload, user_id=ALICE_ID)

    assert result.inserted == 1
    assert result.errors == []
    session.execute.assert_awaited_once()
    rows = session.execute.await_args.args[1]
    assert rows[0]["bank"] == "SBI"


async def test_reviewed_import_rejects_unapproved_new_category():
    payload = ReviewedImportRequest(
        rows=[
            ReviewedImportRow(
                source_row=2,
                amount=50,
                category="Pet Care",
                bank="Slice",
                transaction_date=date(2026, 3, 2),
                is_debit=True,
            )
        ],
        approved_new_categories=[],
    )

    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"grocery": "Grocery"}),
    ):
        result = await import_reviewed_transactions(payload, user_id=ALICE_ID)

    assert result.inserted == 0
    assert len(result.errors) == 1
    assert "Pet Care" in result.errors[0]


def test_reviewed_import_endpoint():
    headers = _auth_headers()
    with patch(
        "tracker.router.transactions.import_reviewed_transactions",
        new=AsyncMock(
            return_value=ReviewedImportResponse(
                inserted=1,
                created_categories=["Pet Care"],
                errors=[],
            )
        ),
    ):
        response = client.post(
            "/transactions/import/reviewed",
            headers=headers,
            json={
                "rows": [
                    {
                        "source_row": 2,
                        "amount": 50,
                        "category": "Pet Care",
                        "bank": "SBI",
                        "transaction_date": "2026-03-02",
                        "is_debit": True,
                        "payment_method": None,
                        "description": None,
                    }
                ],
                "approved_new_categories": ["Pet Care"],
            },
        )
    assert response.status_code == 200
    body = response.json()
    assert body["inserted"] == 1
    assert body["created_categories"] == ["Pet Care"]


def test_excel_rows_from_sbi_xlsx():
    statement = map_statement_cells(read_excel_cells(_sbi_xlsx_bytes()))
    rows = statement.rows
    assert len(rows) == 2
    assert rows[0].transaction_date == "2026-03-05"
    assert rows[0].amount == "1500.00"
    assert rows[0].is_debit == "true"
    assert rows[1].transaction_date == "2026-03-09"
    assert rows[1].amount == "30000.00"
    assert rows[1].is_debit == "false"
    # No opening balance in the file, so row 1 can't be checked.
    assert (statement.reconciled_row_count, statement.checkable_row_count) == (1, 1)


def test_map_header_row_normalises_unseen_bank_headers():
    header = [
        "S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks",
        "Withdrawl Amt (INR )", "Deposit Amount (INR )", "Balance (INR )",
    ]
    assert map_header_row(header) == {
        "date": 2, "description": 4, "debit": 5, "credit": 6, "balance": 7,
    }


def test_map_header_row_exact_date_beats_fuzzy_transaction_type():
    # "transaction type" fuzzy-matches "transaction date"; the exact "Value Date" must win.
    header = ["Value Date", "Transaction Type", "Debit", "Credit", "Balance"]
    assert map_header_row(header)["date"] == 0
    assert map_header_row(["DATE", "TRANSACTION TYPE", "DEBIT", "CREDIT", "BALANCE"])["date"] == 0


def test_map_header_row_kotak_dr_cr_markers():
    header = [
        "Sl. No.", "Transaction Date", "Value Date", "Description", "Chq /Ref No.",
        "Amount", "Dr / Cr", "Balance", "Dr / Cr",
    ]
    assert map_header_row(header) == {
        "date": 1, "description": 3, "amount": 5, "direction": 6, "balance": 7, "balance_sign": 8,
    }


def test_map_statement_cells_reads_dr_cr_markers_and_balance_sign():
    from tracker.bank_import.sbi import read_csv_rows

    statement = map_statement_cells(read_csv_rows(_bank_csv(
        '"1","01-11-2026 10:00:00","ATM","100.00","DR","50.00","CR"',
        '"2","02-11-2026 11:15:00","ATM","80.00","DR","30.00","DR"',
        '"3","03-11-2026 09:00:00","SALARY","130.00","CR","100.00","CR"',
    )))
    assert [r.transaction_date for r in statement.rows] == ["2026-11-01", "2026-11-02", "2026-11-03"]
    assert [r.is_debit for r in statement.rows] == ["true", "true", "false"]
    assert statement.reconciled_row_count == statement.checkable_row_count == 2


def test_map_header_row_needs_date_balance_and_amounts():
    assert map_header_row(["Opening Balance", "", "Debits", "Credits", "Closing Bal"]) is None
    assert map_header_row(["Date", "Particulars", "Amount", "Balance"]) == {
        "date": 0, "description": 1, "amount": 2, "balance": 3,
    }


_BANK_CSV_HEADER = '"Sl. No.","Transaction Date","Description","Amount","Dr / Cr","Balance","Dr / Cr"'


def _bank_csv(*rows: str) -> bytes:
    """Kotak-shaped bank CSV: account line, blank line, header, then the given rows."""
    return "\n".join(['"","","Account Statement"', "", _BANK_CSV_HEADER, *rows, ""]).encode("utf-8")


def _statement_cells(rows: list[tuple]) -> list[tuple]:
    return [
        ("Account holder",),
        ("Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"),
        *rows,
        ("********",),
        ("Brought Forward", "Dr Count"),
        ("1,000.00CR", "2"),
    ]


def test_map_statement_cells_checks_row_one_against_opening_balance():
    statement = map_statement_cells(_statement_cells([
        ("01/11/26", "UPI-SHOP", "100", "", "900.00"),
        ("02/11/26", "SALARY", "", "50.5", "950.50"),
    ]))
    assert [r.is_debit for r in statement.rows] == ["true", "false"]
    assert [r.amount for r in statement.rows] == ["100.00", "50.50"]
    assert [r.source_row for r in statement.rows] == [3, 4]
    assert (statement.reconciled_row_count, statement.checkable_row_count) == (2, 2)


def test_map_statement_cells_reads_newest_first():
    statement = map_statement_cells(_statement_cells([
        ("02/11/26", "SALARY", "", "50.5", "950.50"),
        ("01/11/26", "UPI-SHOP", "100", "", "900.00"),
    ]))
    assert [r.is_debit for r in statement.rows] == ["false", "true"]
    assert statement.reconciled_row_count == statement.checkable_row_count == 2


def test_map_statement_cells_flags_row_that_breaks_the_balance():
    statement = map_statement_cells(_statement_cells([
        ("01/11/26", "UPI-SHOP", "100", "", "900.00"),
        ("02/11/26", "UPI-CAFE", "20", "", "870.00"),
        ("03/11/26", "UPI-BOOKS", "70", "", "800.00"),
    ]))
    assert [r.is_debit for r in statement.rows] == ["true", "", "true"]
    assert (statement.reconciled_row_count, statement.checkable_row_count) == (2, 3)


def test_map_statement_cells_rejects_when_no_row_reconciles():
    with pytest.raises(BankStatementParseError, match="running balance"):
        map_statement_cells(_statement_cells([
            ("01/11/26", "UPI-SHOP", "100", "", "1.00"),
            ("02/11/26", "UPI-CAFE", "20", "", "2.00"),
        ]))


def test_map_statement_cells_slice_layout():
    cells = [
        ("DATE", "DETAILS", "REF NO.", "TRANSACTION TYPE", "DEBIT", "CREDIT", "BALANCE"),
        ("01 Nov '26", "Interest Cr. for 31-Oct-2026", "1", "CREDIT", None, 16.5, 109485.76),
        ("02 Nov '26", "Interest Cr. for 01-Nov-2026", "2", "CREDIT", None, 16.5, 109502.26),
    ]
    statement = map_statement_cells(cells)
    assert [r.transaction_date for r in statement.rows] == ["2026-11-01", "2026-11-02"]
    assert [r.category for r in statement.rows] == ["Other Income", "Other Income"]
    assert statement.reconciled_row_count == statement.checkable_row_count == 1


def test_read_csv_rows_kotak_layout():
    from tracker.bank_import.sbi import read_csv_rows

    content = (
        '﻿"","","Account Statement"\n'
        '"Account No.","XXXX"\n'
        "\n"
        '"Sl. No.","Transaction Date","Amount","Dr / Cr","Balance","Dr / Cr"\n'
        '"1","02-11-2026 20:08:06","1,02,342.00","CR","1,02,971.10","CR"\n'
    ).encode("utf-8")
    rows = read_csv_rows(content)
    assert rows[0] == ("", "", "Account Statement")
    assert rows[2] == ()
    assert rows[3][3] == "Dr / Cr"
    assert rows[4] == ("1", "02-11-2026 20:08:06", "1,02,342.00", "CR", "1,02,971.10", "CR")


def test_read_csv_rows_rejects_non_utf8():
    from tracker.bank_import.sbi import read_csv_rows

    with pytest.raises(BankStatementParseError, match="UTF-8"):
        read_csv_rows("Café,1.00\n".encode("cp1252"))


def test_to_iso_date_accepts_sbi_formats():
    from datetime import date, datetime

    from tracker.bank_import.sbi import _to_iso_date

    assert _to_iso_date("05/03/2026") == "2026-03-05"
    assert _to_iso_date("25-03-2026") == "2026-03-25"
    assert _to_iso_date("05.03.2026") == "2026-03-05"
    assert _to_iso_date(date(2026, 3, 5)) == "2026-03-05"
    assert _to_iso_date(datetime(2026, 3, 5, 10, 30)) == "2026-03-05"
    assert _to_iso_date("2026-03-05") == "2026-03-05"
    assert _to_iso_date("02-11-2026 20:08:06") == "2026-11-02"


async def test_preview_sbi_xlsx_blank_category():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _sbi_xlsx_bytes(),
            user_id=ALICE_ID,
            bank="SBI",
            filename="statement.xlsx",
        )

    assert len(preview.rows) == 2
    assert preview.valid_row_count == 0
    assert all(row.category == "" for row in preview.rows)
    assert all(row.bank == "SBI" for row in preview.rows)
    assert any(issue.field == "category" for issue in preview.rows[0].issues)


async def test_preview_xlsx_works_for_any_bank():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _sbi_xlsx_bytes(),
            user_id=ALICE_ID,
            bank="Kotak",
            filename="statement.xlsx",
        )
    assert preview.file_errors == []
    assert len(preview.rows) == 2
    assert all(row.bank == "Kotak" for row in preview.rows)


async def test_preview_password_required_error():
    with patch(
        "tracker.services.read_excel_cells",
        side_effect=BankStatementPasswordError("Password required to open this file."),
    ):
        preview = await preview_transactions_import(
            b"fake",
            user_id=ALICE_ID,
            bank="SBI",
            filename="locked.xlsx",
        )
    assert preview.rows == []
    assert preview.file_errors == ["Password required to open this file."]


def _make_text_pdf(
    lines: list[str], password: str | None = None, owner_password: str | None = None
) -> bytes:
    """Minimal Helvetica PDF for parser/password tests (no third-party writer)."""
    from io import BytesIO

    from pypdf import PdfReader, PdfWriter

    ops = ["BT", "/F1 9 Tf", "50 750 Td", "11 TL"]
    for i, line in enumerate(lines):
        esc = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        esc = esc.encode("latin-1", "replace").decode("latin-1")
        if i:
            ops.append("T*")
        ops.append(f"({esc}) Tj")
    ops.append("ET")
    stream = ("\n".join(ops)).encode("latin-1")

    pieces: list[bytes] = []
    offsets: list[int] = []

    def add(data: bytes) -> None:
        pieces.append(data)

    def add_obj(n: int, body: bytes) -> None:
        offsets.append(sum(len(p) for p in pieces))
        add(f"{n} 0 obj\n".encode("ascii"))
        add(body)
        add(b"\nendobj\n")

    add(b"%PDF-1.4\n")
    add_obj(1, b"<< /Type /Catalog /Pages 2 0 R >>")
    add_obj(2, b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    add_obj(
        3,
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    )
    add_obj(4, b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    add_obj(5, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    xref_pos = sum(len(p) for p in pieces)
    add(f"xref\n0 {len(offsets) + 1}\n".encode("ascii"))
    add(b"0000000000 65535 f \n")
    for off in offsets:
        add(f"{off:010d} 00000 n \n".encode("ascii"))
    add(
        f"trailer<< /Size {len(offsets) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    data = b"".join(pieces)
    if not password and not owner_password:
        return data
    reader = PdfReader(BytesIO(data))
    writer = PdfWriter()
    writer.append(reader)
    writer.encrypt(user_password=password or "", owner_password=owner_password)
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _slice_pdf_bytes(password: str | None = None, owner_password: str | None = None) -> bytes:
    return _make_text_pdf(
        [
            "01 Jul '26 - 31 Jul '26",
            "Opening balance Total credits Interest earned Total debits Closing balance",
            "Rs.0.00 Rs.100.00 Rs.5.00 Rs.20.00 Rs.85.00",
            "DATE DETAILS REF NO. AMOUNT BALANCE",
            "19 Jul '26 620000158761/Add Funds 202262001947414 Rs.100.00 Rs.100.00",
            "20 Jul '26 Interest Cr. for 19/Jul/2026 2022620159004 Rs.5.00 Rs.105.00",
            "21 Jul '26 UPI/Merchant/Payment 2022620252064 Rs.20.00 Rs.85.00",
            "Need help? Contact our support team",
        ],
        password=password,
        owner_password=owner_password,
    )


def _kotak_pdf_bytes(password: str | None = None) -> bytes:
    return _make_text_pdf(
        [
            "Account Statement 01 Jul 2026 - 31 Jul 2026",
            "Savings Account Transactions",
            "# Date Description Chq/Ref. No. Withdrawal (Dr.) Deposit (Cr.) Balance",
            "- - Opening Balance - - - 1,000.00",
            "1 02 Jul 2026 UPI/Coffee Shop/Payment from",
            "UPI-111 100.00 900.00",
            "2 03 Jul 2026 NEFT SALARY CREDIT",
            "NEFTINW-222 500.00 1,400.00",
            "3 04 Jul 2026 UPI/GROCER/YESB/333/Payment",
            "UPI-333 50.00 1,350.00",
            "Statement Generated on 01 Aug 2026 Page 1 of 2",
            "End of Statement",
            "Account Summary Closing Balance 1,350.00",
            "Important Information ignore this page",
        ],
        password=password,
    )


def test_detect_import_kind_pdf():
    from tracker.services import _detect_import_kind

    assert _detect_import_kind("stmt.pdf", b"%PDF-1.7 anything") == "pdf"
    assert _detect_import_kind(None, b"  %PDF-1.4") == "pdf"
    assert _detect_import_kind("stmt.PDF", b"not pdf magic") == "pdf"


def test_parse_slice_statement_text_debit_and_credit():
    from tracker.bank_import.slice_pdf import parse_slice_statement_text

    text = "\n".join(
        [
            "Opening balance",
            "Rs.0.00 Rs.100.00 Rs.5.00 Rs.20.00 Rs.85.00",
            "DATE DETAILS REF NO. AMOUNT BALANCE",
            "19 Jul '26 620000158761/Add Funds 202262001947414 Rs.100.00 Rs.100.00",
            "20 Jul '26 Interest Cr. for 19/Jul/2026 2022620159004 Rs.5.00 Rs.105.00",
            "21 Jul '26 UPI/Merchant/Payment 2022620252064 Rs.20.00 Rs.85.00",
            "Need help? Contact our support team",
        ]
    )
    rows = parse_slice_statement_text(text)
    assert len(rows) == 3
    assert rows[0].transaction_date == "2026-07-19"
    assert rows[0].amount == "100.00"
    assert rows[0].is_debit == "false"
    assert rows[0].category == ""
    assert "Add Funds" in rows[0].description
    assert rows[1].is_debit == "false"
    assert rows[1].category == "Other Income"
    assert rows[2].amount == "20.00"
    assert rows[2].is_debit == "true"
    assert rows[2].category == ""


def test_parse_slice_statement_text_multi_page_wrapped_and_mismatch():
    from tracker.bank_import.slice_pdf import parse_slice_statement_text

    text = "\n".join(
        [
            "01 Sep '26 - 30 Sep '26",
            "1/2",
            "Opening balance",
            "₹100.00 ₹8,000.00 ₹5.00 ₹0.00 ₹8,105.00",
            "DATE DETAILS REF NO. AMOUNT BALANCE",
            "02 Sep '26 UPI-Credit-624528738839-BORA BHARAT RED",
            "DY-KKBK0000333-7002681900@slc-SR6d6948",
            "20260902359555301 ₹8,000.00 ₹8,100.00",
            "03 Sep '26 Interest Cr. for 02-Sep-2026 20226246159824 ₹5.00 ₹8,105.00",
            "Need help? Contact our support team at help@slice.bank.in slice small finance bank",
            "01 Sep '26 - 30 Sep '26",
            "2/2",
            "04 Sep '26 Unexplained 2026090400001 ₹1.00 ₹9,999.00",
            "05 Sep '26 UPI/Merchant/Payment 2026090500001 ₹99.00 ₹9,900.00",
            "Generated on 02 Oct '26",
            "Need help? Contact our support team at help@slice.bank.in slice small finance bank",
        ]
    )
    rows = parse_slice_statement_text(text)
    assert [r.transaction_date for r in rows] == [
        "2026-09-02",
        "2026-09-03",
        "2026-09-04",
        "2026-09-05",
    ]
    assert rows[0].amount == "8000.00"
    assert rows[0].is_debit == "false"
    assert rows[0].description == (
        "UPI-Credit-624528738839-BORA BHARAT RED DY-KKBK0000333-7002681900@slc-SR6d6948"
    )
    assert rows[1].category == "Other Income"
    # Balance does not reconcile: kept for review with direction blank, not dropped.
    assert rows[2].is_debit == ""
    # Later rows resync on the printed balance instead of cascading into skips.
    assert rows[3].is_debit == "true"
    assert rows[3].amount == "99.00"


def test_parse_kotak_statement_text_multiline_and_end_marker():
    from tracker.bank_import.kotak_pdf import parse_kotak_statement_text

    text = "\n".join(
        [
            "# Date Description Chq/Ref. No. Withdrawal (Dr.) Deposit (Cr.) Balance",
            "- - Opening Balance - - - 1,000.00",
            "1 02 Jul 2026 UPI/Coffee Shop/Payment from",
            "UPI-111 100.00 900.00",
            "2 03 Jul 2026 NEFT SALARY CREDIT",
            "NEFTINW-222 500.00 1,400.00",
            "3 04 Jul 2026 UPI/GROCER/YESB/333/Payment",
            "UPI-333 50.00 1,350.00",
            "End of Statement",
            "99 05 Jul 2026 FAKE AFTER END 10.00 1,340.00",
        ]
    )
    rows = parse_kotak_statement_text(text)
    assert len(rows) == 3
    assert rows[0].source_row == 1
    assert rows[0].is_debit == "true"
    assert rows[0].amount == "100.00"
    assert "Coffee Shop" in rows[0].description
    assert rows[1].is_debit == "false"
    assert rows[1].amount == "500.00"
    assert rows[2].is_debit == "true"
    assert all(r.source_row != 99 for r in rows)


def test_extract_slice_pdf_rows_password():
    from tracker.bank_import.errors import BankStatementPasswordError
    from tracker.bank_import.slice_pdf import extract_slice_pdf_rows

    locked = _slice_pdf_bytes(password="secret")
    with pytest.raises(BankStatementPasswordError):
        extract_slice_pdf_rows(locked)
    with pytest.raises(BankStatementPasswordError):
        extract_slice_pdf_rows(locked, password="wrong")
    rows = extract_slice_pdf_rows(locked, password="secret")
    assert len(rows) == 3
    assert rows[0].is_debit == "false"
    assert rows[2].is_debit == "true"


def test_extract_kotak_pdf_rows():
    from tracker.bank_import.kotak_pdf import extract_kotak_pdf_rows

    rows = extract_kotak_pdf_rows(_kotak_pdf_bytes())
    assert len(rows) == 3
    assert rows[0].transaction_date == "2026-07-02"
    assert rows[1].amount == "500.00"
    assert rows[1].is_debit == "false"


async def test_preview_slice_pdf():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"other income": "Other Income"}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _slice_pdf_bytes(),
            user_id=ALICE_ID,
            bank="Slice",
            filename="slice.pdf",
        )
    assert len(preview.rows) == 3
    assert all(row.bank == "Slice" for row in preview.rows)
    assert preview.rows[0].is_debit == "false"
    assert preview.rows[0].category == ""
    assert preview.rows[1].category == "Other Income"
    assert preview.rows[1].category_is_new is False
    assert preview.rows[2].is_debit == "true"
    assert preview.rows[2].category == ""
    assert any(issue.field == "category" for issue in preview.rows[0].issues)
    assert not any(issue.field == "category" for issue in preview.rows[1].issues)
    assert preview.rows[1].is_ready is True
    assert preview.checkable_row_count is None  # the old Slice PDF parser doesn't count

async def test_preview_pdf_with_owner_password_only_needs_no_password():
    # Encrypted (is_encrypted is True) but opens with an empty user password.
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _slice_pdf_bytes(owner_password="x"),
            user_id=ALICE_ID,
            bank="Slice",
            filename="slice.pdf",
        )
    assert preview.file_errors == []
    assert len(preview.rows) == 3


async def test_preview_pdf_with_user_password_still_requires_it():
    preview = await preview_transactions_import(
        _slice_pdf_bytes(password="secret"),
        user_id=ALICE_ID,
        bank="Slice",
        filename="slice.pdf",
    )
    assert preview.rows == []
    assert preview.file_errors == ["Password required to open this file."]


async def test_preview_kotak_pdf():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _kotak_pdf_bytes(password="bankpw"),
            user_id=ALICE_ID,
            bank="Kotak",
            password="bankpw",
            filename="kotak.pdf",
        )
    assert len(preview.rows) == 3
    assert all(row.bank == "Kotak" for row in preview.rows)


_HDFC_PAGE_1 = [
    "HDFC BANK Statement of account Page 1 of 2",
    "Date Narration Chq./Ref.No. ValueDt Withdrawal Deposit Closing Balance",
    "29/09/2026 UPI-TEST SHOP-TESTSHOP@OKAXIS-NO REMARK 141930666644 29/09/2026 2,200.00 0.00 83,559.00",
    "01/10/2026 INTEREST PAID TILL 30-SEP-2026 30/09/2026 0.00 474.00 84,033.00",
    "08/10/2026",
    "UPI-AMAZON PAY-AMAZONPAYBALANCELOAD@APL-",
    "UTIB0000100-628172017916-REQUEST FROM AM",
    "AZO",
    "628172017916 08/10/2026 100.00 0.00 1,26,767.26",
    "Generation Date: 01/11/2026",
]
_HDFC_PAGE_2 = [
    "HDFC BANK Statement of account Page 2 of 2",
    "09/10/2026 NEFT CR-SALARY 99 09/10/2026 0.00 50,000.00 1,76,767.26",
    "10/10/2026 STUCK 1",
    "line 2",
    "line 3",
    "line 4",
    "line 5",
    "line 6",
    "line 7",
    "line 8",
    "line 9",
    "11/10/2026 UPI-LATER 5 11/10/2026 10.00 0.00 1,76,757.26",
    "**END OF STATEMENT**",
    "12/10/2026 UPI-IGNORED 6 12/10/2026 1.00 0.00 1,76,756.26",
]


def _hdfc_pdf_bytes(password: str | None = None) -> bytes:
    return _make_text_pdf(_HDFC_PAGE_1[:-1] + _HDFC_PAGE_2[1:2] + _HDFC_PAGE_2[-2:], password=password)


def test_parse_hdfc_statement_text_pages_wraps_and_end_marker():
    from tracker.bank_import.hdfc_pdf import parse_hdfc_statement_text

    rows = parse_hdfc_statement_text(chr(10).join(_HDFC_PAGE_1 + _HDFC_PAGE_2))
    assert len(rows) == 6
    assert (rows[0].transaction_date, rows[0].amount, rows[0].is_debit) == (
        "2026-09-29", "2200.00", "true",
    )
    assert (rows[1].amount, rows[1].is_debit) == ("474.00", "false")
    assert "REQUEST FROM AMAZO 628172017916" in rows[2].description
    assert rows[3].is_debit == "false"
    assert (rows[4].amount, rows[4].is_debit) == ("", "")
    assert rows[4].transaction_date == "2026-10-10"
    assert rows[5].description == "UPI-LATER 5"


def test_parse_hdfc_statement_text_no_rows():
    from tracker.bank_import.hdfc_pdf import parse_hdfc_statement_text

    with pytest.raises(BankStatementParseError):
        parse_hdfc_statement_text("nothing here")


def test_extract_hdfc_pdf_rows():
    from tracker.bank_import.hdfc_pdf import extract_hdfc_pdf_rows

    rows = extract_hdfc_pdf_rows(_hdfc_pdf_bytes(password="pw"), password="pw")
    assert len(rows) == 4
    assert rows[2].description.endswith("628172017916")


async def test_preview_hdfc_pdf():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _hdfc_pdf_bytes(),
            user_id=ALICE_ID,
            bank="HDFC",
            filename="hdfc.pdf",
        )
    assert len(preview.rows) == 4
    assert all(row.bank == "HDFC" for row in preview.rows)


def _sbi_pdf_bytes(password: str | None = None) -> bytes:
    return _make_text_pdf(
        [
            "STATEMENT OF ACCOUNT",
            "State Bank of India",
            "Balance",
            "05/03/2026 05/03/2026",
            "DIRECT DR   0043997836858 OF",
            "Mr TEST USER AT 02053",
            "- 1,500.00 - 1,78,167.47",
            "09/03/2026 09/03/2026",
            "DEP TFR",
            "UPI/CR/643475486685/TEST",
            "- - 30,000.00 2,08,167.47",
            "25/03/2026 25/03/2026 INTEREST CREDIT - - 1,279.00 2,09,447.47",
            "27/03/2026 27/03/2026",
            "ATM WDL   ATM CASH",
            "- 5,000.00 - 2,04,447.47",
            "1Page no.",
            "Statement Summary : 01-03-2026 To 02-08-2026",
            "Brought Forward Dr Count Cr Count",
        ],
        password=password,
    )


def test_parse_sbi_pdf_statement_text_debit_credit_and_interest():
    from tracker.bank_import.sbi_pdf import parse_sbi_pdf_statement_text

    text = "\n".join(
        [
            "Balance",
            "05/03/2026 05/03/2026",
            "DIRECT DR   0043997836858 OF",
            "Mr TEST USER AT 02053",
            "- 1,500.00 - 1,78,167.47",
            "09/03/2026 09/03/2026",
            "DEP TFR UPI/CR/123/TEST",
            "- - 30,000.00 2,08,167.47",
            "25/03/2026 25/03/2026 INTEREST CREDIT - - 1,279.00 2,09,447.47",
            "Statement Summary : 01-03-2026 To 02-08-2026",
        ]
    )
    rows = parse_sbi_pdf_statement_text(text)
    assert len(rows) == 3
    assert rows[0].transaction_date == "2026-03-05"
    assert rows[0].amount == "1500.00"
    assert rows[0].is_debit == "true"
    assert "DIRECT DR" in rows[0].description
    assert rows[1].is_debit == "false"
    assert rows[1].amount == "30000.00"
    assert rows[2].description == "INTEREST CREDIT"
    assert rows[2].category == "Other Income"
    assert rows[2].is_debit == "false"


def test_extract_sbi_pdf_rows_password():
    from tracker.bank_import.errors import BankStatementPasswordError
    from tracker.bank_import.sbi_pdf import extract_sbi_pdf_rows

    locked = _sbi_pdf_bytes(password="secret")
    with pytest.raises(BankStatementPasswordError):
        extract_sbi_pdf_rows(locked)
    rows = extract_sbi_pdf_rows(locked, password="secret")
    assert len(rows) == 4
    assert rows[0].is_debit == "true"
    assert rows[1].is_debit == "false"
    assert rows[2].category == "Other Income"


async def test_preview_sbi_pdf():
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"other income": "Other Income"}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            _sbi_pdf_bytes(),
            user_id=ALICE_ID,
            bank="SBI",
            filename="sbi.pdf",
        )
    assert len(preview.rows) == 4
    assert all(row.bank == "SBI" for row in preview.rows)
    assert preview.rows[0].is_debit == "true"
    assert preview.rows[2].category == "Other Income"
    assert preview.rows[2].is_ready is True


async def test_preview_flags_intra_file_duplicates():
    csv_bytes = _bank_csv(
        '"1","01-03-2026 10:00:00","Same txn","100.00","DR","900.00","CR"',
        '"2","01-03-2026 11:00:00","Different wording","100.00","DR","800.00","CR"',
        '"3","02-03-2026 09:00:00","Other","50.00","DR","750.00","CR"',
    )
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"grocery": "Grocery"}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ):
        preview = await preview_transactions_import(
            csv_bytes,
            user_id=ALICE_ID,
            bank="SBI",
            filename="statement.csv",
        )

    assert preview.duplicate_row_count == 1
    assert preview.rows[0].is_duplicate is False
    assert preview.rows[1].is_duplicate is True
    assert any(issue.code == "duplicate" for issue in preview.rows[1].issues)
    assert preview.rows[2].is_duplicate is False


async def test_preview_flags_existing_ledger_duplicates():
    from datetime import date as date_cls

    from tracker.services import _duplicate_key

    existing_key = _duplicate_key(
        bank="Kotak",
        transaction_date=date_cls(2026, 3, 1),
        amount=100.0,
        is_debit=True,
    )
    csv_bytes = _bank_csv(
        '"1","01-03-2026 10:00:00","Manual note","100.00","DR","900.00","CR"',
        '"2","02-03-2026 09:00:00","Tea","50.00","DR","850.00","CR"',
    )
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"grocery": "Grocery"}),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ), patch(
        "tracker.services._load_existing_duplicate_keys",
        new=AsyncMock(return_value={existing_key}),
    ):
        preview = await preview_transactions_import(
            csv_bytes,
            user_id=ALICE_ID,
            bank="Kotak",
            filename="statement.csv",
        )

    assert preview.rows[0].is_duplicate is True
    assert preview.rows[1].is_duplicate is False
    assert preview.duplicate_row_count == 1


async def test_reviewed_import_skips_duplicates_unless_forced():
    from datetime import date as date_cls

    from tracker.services import _duplicate_key

    existing_key = _duplicate_key(
        bank="SBI",
        transaction_date=date_cls(2026, 3, 1),
        amount=100.0,
        is_debit=True,
    )
    payload = ReviewedImportRequest(
        rows=[
            ReviewedImportRow(
                source_row=2,
                amount=100,
                category="Grocery",
                bank="SBI",
                transaction_date=date_cls(2026, 3, 1),
                is_debit=True,
                description="Imported wording",
                force_duplicate=False,
            ),
            ReviewedImportRow(
                source_row=3,
                amount=50,
                category="Grocery",
                bank="SBI",
                transaction_date=date_cls(2026, 3, 2),
                is_debit=True,
                description="Other",
                force_duplicate=False,
            ),
            ReviewedImportRow(
                source_row=4,
                amount=100,
                category="Grocery",
                bank="SBI",
                transaction_date=date_cls(2026, 3, 1),
                is_debit=True,
                description="Forced duplicate",
                force_duplicate=True,
            ),
        ],
        approved_new_categories=[],
    )

    with patch(
        "tracker.services.resolve_category_name",
        new=AsyncMock(return_value="Grocery"),
    ), patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value={"grocery": "Grocery"}),
    ), patch(
        "tracker.services._load_existing_duplicate_keys",
        new=AsyncMock(return_value={existing_key}),
    ), patch("tracker.services.get_connection") as mock_conn:
        session = AsyncMock()
        mock_conn.return_value.__aenter__.return_value = session
        result = await import_reviewed_transactions(payload, user_id=ALICE_ID)

    assert result.inserted == 2
    assert result.skipped_duplicates == 1
    assert result.errors == []
    session.execute.assert_awaited_once()
    rows = session.execute.await_args.args[1]
    assert len(rows) == 2
    assert {row["description"] for row in rows} == {"Forced duplicate", "Other"}


async def test_export_transactions_csv_includes_bank():
    from tracker.services import export_transactions_csv

    mapping_rows = [
        {
            "transaction_date": date(2026, 3, 1),
            "category": "Grocery",
            "amount": 100,
            "is_debit": True,
            "description": "Milk",
            "payment_method": "UPI",
            "bank": "Kotak",
        },
        {
            "transaction_date": date(2026, 3, 2),
            "category": "Dining",
            "amount": 50,
            "is_debit": True,
            "description": "Lunch",
            "payment_method": "Card",
            "bank": None,
        },
    ]

    class _Result:
        def mappings(self):
            return self

        def all(self):
            return mapping_rows

    with patch("tracker.services.get_readonly_connection") as mock_conn:
        session = AsyncMock()
        session.execute = AsyncMock(return_value=_Result())
        mock_conn.return_value.__aenter__.return_value = session
        csv_text = await export_transactions_csv(
            date(2026, 3, 1),
            date(2026, 3, 31),
            category=None,
            user_id=ALICE_ID,
        )

    lines = csv_text.strip().splitlines()
    assert lines[0].endswith(",bank")
    assert "Kotak" in lines[1]
    assert lines[2].endswith(",")  # null bank exports as empty


async def test_preview_sbi_xlsx_fills_category_from_history():
    known = {"food": "Food"}
    content = _sbi_xlsx_bytes()
    raw_rows = map_statement_cells(read_excel_cells(content)).rows
    history = [(raw_rows[0].description, "Food")]
    with patch(
        "tracker.services.known_category_map",
        new=AsyncMock(return_value=known),
    ), patch(
        "tracker.services.list_missing_category_names",
        new=AsyncMock(return_value=[]),
    ), patch(
        "tracker.category_service._load_history",
        new=AsyncMock(return_value=history),
    ):
        preview = await preview_transactions_import(
            content,
            user_id=ALICE_ID,
            bank="SBI",
            filename="statement.xlsx",
        )

    first = preview.rows[0]
    assert first.category == "Food"
    assert first.category_from_history
    assert first.is_ready


def test_pdf_engine_centred_narration_belongs_to_its_row():
    """HDFC centres a long narration on the date line; the plain text order says whose lines are whose."""
    from tracker.bank_import.statement import parse_statement_pages

    layout = (
        "Date       Narration                 Chq./Ref.No.   Withdrawal Amt.   Deposit Amt.   Closing Balance\n"
        "\n"
        "01/10/26   SHOP ONE                  111            100.00            0.00           900.00\n"
        "           LONG NAME START\n"
        "02/10/26   LONG NAME MIDDLE          222            0.00              50.00          950.00\n"
        "           LONG NAME END\n"
        "           STATEMENT SUMMARY :-\n"
        "           Opening Balance           Debits\n"
        "           1,000.00                  100.00\n"
    )
    plain = (
        "01/10/26\nSHOP ONE\n111 01/10/26 100.00 0.00 900.00\n"
        "02/10/26\nLONG NAME START\nLONG NAME MIDDLE\nLONG NAME END\n222 02/10/26 0.00 50.00 950.00\n"
    )
    statement = parse_statement_pages([layout], [plain])
    assert [(r.transaction_date, r.description, r.amount, r.is_debit) for r in statement.rows] == [
        ("2026-10-01", "SHOP ONE", "100.00", "true"),
        ("2026-10-02", "LONG NAME START LONG NAME MIDDLE LONG NAME END", "50.00", "false"),
    ]
    assert statement.reconciled_row_count == statement.checkable_row_count == 2


def test_pdf_engine_narration_split_across_pages_stays_with_its_row():
    """Kotak: row number before the date, opening balance in the table, a narration line on the next page."""
    from tracker.bank_import.statement import parse_statement_pages

    header = "#   Date          Description     Chq/Ref. No.   Withdrawal (Dr.)   Deposit (Cr.)   Balance\n"
    page1 = (
        header
        + "-   -             Opening Balance -              -                  -               1,000.00\n"
        "1   01 Oct 2026   UPI/FIRST       UPI-1          100.00                             900.00\n"
    )
    page2 = (
        header
        + "\n"
        "                  PART TWO\n"
        "2   02 Oct 2026   UPI/SECOND      UPI-2                             50.00           950.00\n"
    )
    plain = "1 01 Oct 2026 UPI/FIRST UPI-1 100.00 900.00\nPART TWO\n2 02 Oct 2026 UPI/SECOND UPI-2 50.00 950.00\n"
    statement = parse_statement_pages([page1, page2], [plain])
    assert [r.description for r in statement.rows] == ["UPI/FIRST PART TWO", "UPI/SECOND"]
    assert statement.reconciled_row_count == statement.checkable_row_count == 2


def test_pdf_engine_without_header_reads_newest_first():
    """SBI prints no header text: the last two amounts on a dated line are amount and balance."""
    from tracker.bank_import.statement import parse_statement_pages

    layout = (
        "05/08/2026   05/08/2026   WDL TFR      -        200.00   -        700.00\n"
        "                          UPI/SHOP\n"
        "01/08/2026   01/08/2026   INTEREST     -        -        100.00   900.00\n"
        "\n"
        "Brought Forward\n"
        "   800.00CR\n"
    )
    statement = parse_statement_pages([layout], [layout])
    assert [(r.description, r.amount, r.is_debit) for r in statement.rows] == [
        ("WDL TFR UPI/SHOP", "200.00", "true"),
        ("INTEREST", "100.00", "false"),
    ]
    assert statement.reconciled_row_count == statement.checkable_row_count == 2


def test_pdf_engine_rejects_text_without_rows():
    from tracker.bank_import.statement import parse_statement_pages

    with pytest.raises(BankStatementParseError):
        parse_statement_pages(["Dear customer,\nYour card bill of 1,200.00 is due on 05/08/2026.\n"], [""])
