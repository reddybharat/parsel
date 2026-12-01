"""
Shared constants for the tracker (transaction categories, etc.).
"""

# How the transaction was paid (exact values stored in DB)
PAYMENT_METHODS = [
    "Cash",
    "UPI",
    "Bank transfer",
    "Card",
    "Wallet",
    "NEFT",
    "Other",
]

# Bank / account source (exact values stored in DB)
BANKS = [
    "SBI",
    "Kotak",
    "Slice",
    "HDFC",
]
BANK_NAME_MAX_LENGTH = 40
BANK_NAME_FORBIDDEN_CHARS = ("/", "\\")
BANK_SBI = "SBI"
BANK_KOTAK = "Kotak"
BANK_SLICE = "Slice"
BANK_HDFC = "HDFC"

# Used in spend aggregates (trend, monthly spend); not treated as consumption.
INVESTMENTS_CATEGORY = "Investments"
SELF_TRANSFER_CATEGORY = "Self Transfer"
WALLET_TOP_UP_CATEGORY = "Wallet Top-up"
NON_SPEND_CATEGORIES = (
    INVESTMENTS_CATEGORY,
    SELF_TRANSFER_CATEGORY,
    WALLET_TOP_UP_CATEGORY,
)

# Locked system category names are always offered. Each user can also persist a
# small set of custom names in their preferences.
CATEGORY_NAME_MAX_LENGTH = 40
MAX_CUSTOM_CATEGORIES = 10
MAX_CATEGORY_MONTHLY_LIMIT = 10_000_000

MAX_DASHBOARD_CATEGORIES = 8

NON_BUDGET_CATEGORIES = (
    *NON_SPEND_CATEGORIES,
    "Income",
    "Other Income",
    "Refunds",
    "Money Lent",
)

# shortcut: flat split for every income level; tune per income band if users find it off.
DEFAULT_BUDGET_SHARE: dict[str, float] = {
    "Rent": 0.25,
    "Grocery": 0.10,
    "Dining": 0.05,
    "Transportation": 0.05,
    "Shopping": 0.05,
    "Utilities": 0.04,
    "Health": 0.03,
    "Personal": 0.03,
    "Travel": 0.03,
    "Entertainment": 0.03,
    "Subscriptions": 0.02,
    "Misc": 0.02,
    "Gifts": 0.01,
}

SYSTEM_CATEGORIES = [
    "Dining",
    "EMI",
    "Entertainment",
    "Gifts",
    "Grocery",
    "Health",
    "Housing",
    "Income",
    "Investments",
    "Misc",
    "Money Lent",
    "Other Income",
    "Personal",
    "Refunds",
    "Rent",
    "Self Transfer",
    "Shopping",
    "Subscriptions",
    "Transportation",
    "Travel",
    "Utilities",
    "Wallet Top-up",
]

# Back-compat alias for older imports / chat schema text.
CATEGORIES = SYSTEM_CATEGORIES

