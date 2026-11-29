from fastapi import APIRouter, Depends

from auth.deps import get_current_user
from auth.models import User
from tracker.bank_service import list_active_bank_names
from tracker.category_service import list_categories
from tracker.constants import BANKS, PAYMENT_METHODS
from tracker.schemas import CategoryResponse

router = APIRouter(prefix="/config", tags=["config"])


@router.get("/tracker")
async def tracker_config(current_user: User = Depends(get_current_user)) -> dict:
    rows = await list_categories(current_user.id)
    active_banks = await list_active_bank_names(current_user.id)
    return {
        "categories": [
            CategoryResponse(
                name=row.name,
                is_system=bool(row.is_system),
                monthly_limit=row.monthly_limit,
                budgetable=row.budgetable,
                default_budget_share=row.default_budget_share,
                on_dashboard=row.on_dashboard,
            ).model_dump()
            for row in rows
        ],
        "payment_methods": PAYMENT_METHODS,
        # Entry dropdowns / import use active profile banks only.
        "banks": active_banks,
        # Full catalog of known institutions (for the "add bank" picker).
        "bank_catalog": BANKS,
    }
