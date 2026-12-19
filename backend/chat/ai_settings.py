"""Per-account Ask Parsel settings (users.preferences["ai"]) and the local Ollama model list."""

from __future__ import annotations

import os
import uuid

import ollama
from pydantic import BaseModel

from auth.service import get_user_by_id, update_me
from chat.exceptions import AISettingsError
from common.logger import get_logger

logger = get_logger(__name__)

DEFAULT_OLLAMA_MODEL = "qwen3.5:4b"
DEFAULT_OLLAMA_HOST = "http://localhost:11434"
# shortcut: name check only; Ollama's list has no model-type field. Use /api/show capabilities if it misses some.
NON_CHAT_MODEL_MARKERS = ("embed",)


class AiSettings(BaseModel):
    enabled: bool = False
    model: str | None = None


class OllamaModel(BaseModel):
    name: str
    size: int


class OllamaStatus(BaseModel):
    running: bool
    models: list[OllamaModel]


def ollama_host() -> str:
    """Read at call time so load_dotenv() has already run."""
    return os.getenv("OLLAMA_HOST") or DEFAULT_OLLAMA_HOST


async def get_ai_settings(user_id: uuid.UUID) -> AiSettings:
    user = await get_user_by_id(user_id)
    prefs = user.preferences if user and isinstance(user.preferences, dict) else {}
    raw = prefs.get("ai")
    return AiSettings.model_validate(raw) if isinstance(raw, dict) else AiSettings()


async def list_ollama_models() -> OllamaStatus:
    host = ollama_host()
    try:
        listed = await ollama.AsyncClient(host=host).list()
    except ConnectionError:
        logger.warning("Ollama not reachable at %s", host)
        return OllamaStatus(running=False, models=[])
    models = [
        OllamaModel(name=m.model, size=m.size or 0)
        for m in listed.models
        if m.model and not any(marker in m.model.lower() for marker in NON_CHAT_MODEL_MARKERS)
    ]
    return OllamaStatus(running=True, models=models)


async def update_ai_settings(
    user_id: uuid.UUID, enabled: bool | None = None, model: str | None = None
) -> AiSettings:
    current = await get_ai_settings(user_id)
    new = current.model_copy()

    if enabled is False:
        new.enabled = False
    elif model is not None or enabled:
        installed = [m.name for m in (await list_ollama_models()).models]
        if model is not None:
            if model not in installed:
                raise AISettingsError("That model isn't installed.")
            new.model = model
        if enabled:
            if new.model not in installed:
                if not installed:
                    raise AISettingsError("Start Ollama and download a model first.")
                new.model = DEFAULT_OLLAMA_MODEL if DEFAULT_OLLAMA_MODEL in installed else installed[0]
            new.enabled = True

    # _merge_preferences is shallow, so always write the whole "ai" dict.
    await update_me(user_id, preferences={"ai": new.model_dump()})
    logger.info("AI settings updated user=%s enabled=%s model=%s", user_id, new.enabled, new.model)
    return new
