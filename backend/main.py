"""
Personal Finance Tracker - FastAPI MVP.
All monetary values in INR (₹). Stores data in SQLite (DATABASE_PATH, default data/parsel.db).
"""

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from auth.deps import get_current_user
from auth.router import router as auth_router
from chat.router.chat import router as chat_router
from common.database import init_database
from common.logger import get_logger
from tracker.router.config import router as config_router
from tracker.router.categories import router as categories_router
from tracker.router.banks import router as banks_router
from tracker.router.dashboard import router as dashboard_router
from tracker.router.transactions import router as transactions_router

load_dotenv()
logger = get_logger(__name__)

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

_is_production = os.getenv("ENV", "").strip().lower() == "production"


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_database()
    if os.getenv("GROQ_API_KEY"):
        logger.warning("GROQ_API_KEY is set but ignored; Ask Parsel runs on Ollama now.")
    yield


app = FastAPI(
    title="Parsel API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    return {"message": "Parsel API", "docs": "/docs"}


_auth_deps = [Depends(get_current_user)]

app.include_router(auth_router)
app.include_router(transactions_router, dependencies=_auth_deps)
app.include_router(categories_router, dependencies=_auth_deps)
app.include_router(banks_router, dependencies=_auth_deps)
app.include_router(dashboard_router, dependencies=_auth_deps)
app.include_router(chat_router, dependencies=_auth_deps)
app.include_router(config_router, dependencies=_auth_deps)
