"""
Pydantic models for the tracker. All monetary values in INR (₹).
"""

from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator
from pydantic.config import ConfigDict

from tracker.bank_service import validate_bank_name
from tracker.constants import CATEGORY_NAME_MAX_LENGTH, PAYMENT_METHODS
from tracker.category_service import normalize_category_name


def _validate_bank_required(v: object) -> str:
    if v is None or (isinstance(v, str) and not str(v).strip()):
        raise ValueError("Please select a bank.")
    return validate_bank_name(v)


def _validate_bank_optional(v: object) -> Optional[str]:
    if v is None:
        return None
    if isinstance(v, str) and not v.strip():
        raise ValueError("Please select a bank.")
    return _validate_bank_required(v)


class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=CATEGORY_NAME_MAX_LENGTH)


class CategoryRename(BaseModel):
    old_name: str = Field(..., min_length=1, max_length=CATEGORY_NAME_MAX_LENGTH)
    new_name: str = Field(..., min_length=1, max_length=CATEGORY_NAME_MAX_LENGTH)


class CategoryResponse(BaseModel):
    name: str
    is_system: bool
    monthly_limit: Optional[float] = None
    budgetable: bool = True
    default_budget_share: Optional[float] = None
    on_dashboard: bool = False


class CategoryLimitUpdate(BaseModel):
    monthly_limit: Optional[float] = None


class CategoryLimitsUpdate(BaseModel):
    limits: dict[str, Optional[float]]
    dashboard: Optional[list[str]] = None


_MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"


class UserBankResponse(BaseModel):
    bank: str
    opening_balance: float
    opening_month: str  # YYYY-MM
    is_active: bool


class UserBankCreate(BaseModel):
    bank: str
    opening_balance: float = Field(..., ge=0, description="Opening balance in INR (>= 0)")
    opening_month: str = Field(..., pattern=_MONTH_PATTERN, description="Opening month as YYYY-MM")

    @field_validator("bank", mode="before")
    @classmethod
    def bank_required(cls, v: object) -> str:
        return _validate_bank_required(v)


class UserBankUpdate(BaseModel):
    opening_balance: Optional[float] = Field(None, ge=0)
    opening_month: Optional[str] = Field(None, pattern=_MONTH_PATTERN)
    is_active: Optional[bool] = None


class TransactionCreate(BaseModel):
    amount: float = Field(..., gt=0, description="Amount in INR (must be > 0)")
    category: str = Field(..., min_length=1)
    bank: str
    # Omitted or blank/null in JSON is stored as NULL when the column allows it.
    payment_method: Optional[str] = None
    transaction_date: date = Field(default_factory=date.today)
    description: Optional[str] = None
    # When True => Debit (rendered as negative amount in UI).
    # When False => Credit (rendered as positive amount in UI).
    is_debit: bool = True

    @field_validator("category", mode="before")
    @classmethod
    def category_required(cls, v: object) -> str:
        if v is None or (isinstance(v, str) and not str(v).strip()):
            raise ValueError("Please select a category.")
        s = normalize_category_name(str(v))
        if not s:
            raise ValueError("Please select a category.")
        if len(s) > CATEGORY_NAME_MAX_LENGTH:
            raise ValueError(
                f"Category name must be at most {CATEGORY_NAME_MAX_LENGTH} characters."
            )
        return s

    @field_validator("bank", mode="before")
    @classmethod
    def bank_required(cls, v: object) -> str:
        return _validate_bank_required(v)

    @field_validator("amount")
    @classmethod
    def amount_must_be_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("Amount must be greater than 0.")
        return v

    @field_validator("transaction_date")
    @classmethod
    def transaction_date_not_in_future(cls, v: date) -> date:
        if v > date.today():
            raise ValueError("Transaction date cannot be in the future.")
        return v

    @field_validator("payment_method", mode="before")
    @classmethod
    def payment_method_optional(cls, v: object) -> Optional[str]:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        s = str(v).strip()
        if s not in PAYMENT_METHODS:
            raise ValueError(
                f"Invalid payment_method. Must be one of: {', '.join(PAYMENT_METHODS)}"
            )
        return s


class TransactionUpdate(BaseModel):
    """Optional fields for PATCH; only provided fields are updated."""

    amount: Optional[float] = Field(None, gt=0, description="Amount in INR (must be > 0)")
    category: Optional[str] = None
    bank: Optional[str] = None
    payment_method: Optional[str] = None
    transaction_date: Optional[date] = None
    description: Optional[str] = None
    is_debit: Optional[bool] = None

    @field_validator("category", mode="before")
    @classmethod
    def category_normalized_if_present(cls, v: object) -> Optional[str]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            return None
        s = normalize_category_name(str(v))
        if not s:
            return None
        if len(s) > CATEGORY_NAME_MAX_LENGTH:
            raise ValueError(
                f"Category name must be at most {CATEGORY_NAME_MAX_LENGTH} characters."
            )
        return s

    @field_validator("bank", mode="before")
    @classmethod
    def bank_if_present(cls, v: object) -> Optional[str]:
        return _validate_bank_optional(v)

    @field_validator("payment_method")
    @classmethod
    def payment_method_must_be_allowed_if_present(cls, v: Optional[str]) -> Optional[str]:
        if v is None or (isinstance(v, str) and not v.strip()):
            return v
        v = v.strip()
        if v not in PAYMENT_METHODS:
            raise ValueError(
                f"Invalid payment_method. Must be one of: {', '.join(PAYMENT_METHODS)}"
            )
        return v

    @field_validator("amount")
    @classmethod
    def amount_must_be_positive_if_present(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and v <= 0:
            raise ValueError("Amount must be greater than 0.")
        return v

    @field_validator("transaction_date")
    @classmethod
    def transaction_date_not_in_future_if_present(cls, v: Optional[date]) -> Optional[date]:
        if v is not None and v > date.today():
            raise ValueError("Transaction date cannot be in the future.")
        return v


class TransactionResponse(BaseModel):
    id: str
    amount: float
    is_debit: bool
    category: str
    bank: Optional[str] = None
    payment_method: Optional[str] = None
    transaction_date: date
    description: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    version_no: int

    model_config = ConfigDict(from_attributes=True)


class TransactionsSearchResult(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[TransactionResponse]


class DashboardBankBalance(BaseModel):
    bank: str
    balance: float


class DashboardSummaryResponse(BaseModel):
    portfolio_net: float
    current_month_spend: float
    previous_month_spend: float
    spend_delta_pct: Optional[float] = None
    # Selected profile banks whose opening month is after the focus month, so
    # they are excluded from portfolio_net (surfaced as a hint in the UI).
    missing_opening_banks: list[str] = Field(default_factory=list)
    # Per-bank closing balance behind portfolio_net (covered banks only).
    bank_balances: list[DashboardBankBalance] = Field(default_factory=list)


class DashboardTrendPoint(BaseModel):
    month_label: str
    spend: float


class DashboardTrendResponse(BaseModel):
    months: int
    points: list[DashboardTrendPoint]


class DashboardRecentItem(BaseModel):
    id: str
    transaction_date: date
    category: str
    bank: Optional[str] = None
    payment_method: Optional[str] = None
    amount: float
    is_debit: bool
    description: Optional[str] = None


class DashboardRecentResponse(BaseModel):
    items: list[DashboardRecentItem]


class DashboardInvestmentGroup(BaseModel):
    """Investments debits to one merchant in the focus month."""

    label: str
    bank: Optional[str] = None
    count: int
    amount: float
    last_date: date


class DashboardMissingInvestment(BaseModel):
    """Paid in each of the two months before; nothing yet this month."""

    label: str
    bank: Optional[str] = None
    amount: float
    last_date: date


class DashboardInvestmentsResponse(BaseModel):
    previous_total: float = 0.0
    items: list[DashboardInvestmentGroup] = Field(default_factory=list)
    missing: list[DashboardMissingInvestment] = Field(default_factory=list)


class DashboardTopCategory(BaseModel):
    category: Optional[str] = None
    spend: float = 0.0


class DashboardHighlightsResponse(BaseModel):
    top_category: DashboardTopCategory
    total_inflow: float = 0.0
    current_month_investments: float = 0.0


class DashboardDailySpendPoint(BaseModel):
    day: int
    spend: float


class DashboardDailySpendSeries(BaseModel):
    bank: str
    points: list[DashboardDailySpendPoint]


class DashboardDailySpendResponse(BaseModel):
    month_label: str
    total: float
    # One series per bank that has spend in the focus month.
    series: list[DashboardDailySpendSeries] = Field(default_factory=list)


class DashboardCategorySpendItem(BaseModel):
    category: str
    spend: float
    prev_spend: float = 0.0
    txn_count: int = 0


class DashboardCategorySpendResponse(BaseModel):
    items: list[DashboardCategorySpendItem]


class InsightLink(BaseModel):
    """Ledger filters that bring back the rows a card counted."""

    start: Optional[date] = None
    end: Optional[date] = None
    category: Optional[str] = None
    bank: Optional[str] = None
    q: Optional[str] = None
    direction: Optional[Literal["debit", "credit"]] = None


class InsightCard(BaseModel):
    kind: str
    sentence: str
    basis: str
    txn_count: int = 0
    link: Optional[InsightLink] = None
    action: Literal["ledger", "import"] = "ledger"
    question: Optional[str] = None
    warn: bool = False


class MonthlyInsightResponse(BaseModel):
    insights: list[InsightCard]


class BankFreshness(BaseModel):
    bank: str
    last_transaction_date: Optional[date] = None
    last_added_at: Optional[datetime] = None


class DashboardOverviewResponse(BaseModel):
    summary: DashboardSummaryResponse
    trend: DashboardTrendResponse
    recent: DashboardRecentResponse
    biggest: DashboardRecentResponse = Field(default_factory=lambda: DashboardRecentResponse(items=[]))
    investments: DashboardInvestmentsResponse = Field(default_factory=DashboardInvestmentsResponse)
    highlights: DashboardHighlightsResponse
    daily_spend: DashboardDailySpendResponse
    category_spend: DashboardCategorySpendResponse
    active_banks: list[str] = Field(default_factory=list)
    freshness: list[BankFreshness] = Field(default_factory=list)


class ImportFieldIssue(BaseModel):
    field: str
    code: str
    message: str


class ImportPreviewRow(BaseModel):
    source_row: int
    transaction_date: str
    category: str
    amount: str
    is_debit: str
    bank: str
    description: Optional[str] = None
    payment_method: Optional[str] = None
    issues: list[ImportFieldIssue] = Field(default_factory=list)
    is_ready: bool = False
    category_is_new: bool = False
    is_duplicate: bool = False
    category_from_history: bool = False


class ImportPreviewResponse(BaseModel):
    rows: list[ImportPreviewRow] = Field(default_factory=list)
    file_errors: list[str] = Field(default_factory=list)
    new_categories: list[str] = Field(default_factory=list)
    valid_row_count: int = 0
    duplicate_row_count: int = 0
    errors: list[str] = Field(default_factory=list)
    # Rows that match the statement's running balance, out of those that can be checked.
    # None when the path doesn't check the balance (the old per-bank PDF parsers).
    reconciled_row_count: Optional[int] = None
    checkable_row_count: Optional[int] = None


class ReviewedImportRow(BaseModel):
    source_row: int
    amount: float = Field(..., gt=0)
    category: str = Field(..., min_length=1)
    bank: str
    payment_method: Optional[str] = None
    transaction_date: date
    description: Optional[str] = None
    is_debit: bool = True
    force_duplicate: bool = False

    @field_validator("category", mode="before")
    @classmethod
    def category_required(cls, v: object) -> str:
        if v is None or (isinstance(v, str) and not str(v).strip()):
            raise ValueError("Please select a category.")
        s = normalize_category_name(str(v))
        if not s:
            raise ValueError("Please select a category.")
        if len(s) > CATEGORY_NAME_MAX_LENGTH:
            raise ValueError(
                f"Category name must be at most {CATEGORY_NAME_MAX_LENGTH} characters."
            )
        return s

    @field_validator("bank", mode="before")
    @classmethod
    def bank_required(cls, v: object) -> str:
        return _validate_bank_required(v)

    @field_validator("amount")
    @classmethod
    def amount_must_be_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("Amount must be greater than 0.")
        return v

    @field_validator("transaction_date")
    @classmethod
    def transaction_date_not_in_future(cls, v: date) -> date:
        if v > date.today():
            raise ValueError("Transaction date cannot be in the future.")
        return v

    @field_validator("payment_method", mode="before")
    @classmethod
    def payment_method_optional(cls, v: object) -> Optional[str]:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        s = str(v).strip()
        if s not in PAYMENT_METHODS:
            raise ValueError(
                f"Invalid payment_method. Must be one of: {', '.join(PAYMENT_METHODS)}"
            )
        return s


class ReviewedImportRequest(BaseModel):
    rows: list[ReviewedImportRow] = Field(..., min_length=1)
    approved_new_categories: list[str] = Field(default_factory=list)


class ReviewedImportResponse(BaseModel):
    inserted: int
    created_categories: list[str] = Field(default_factory=list)
    skipped_duplicates: int = 0
    errors: list[str] = Field(default_factory=list)
