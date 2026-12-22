"""LLM initialization for the SQL agent and the Overview insight: the account's local Ollama model."""

import asyncio
import random
import uuid

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_ollama import ChatOllama

from chat.ai_settings import get_ai_settings, ollama_host
from chat.exceptions import AIDisabledError
from common.logger import get_logger

logger = get_logger(__name__)

# Starting value; set to about 2x the measured prompt size (prompt_eval_count).
OLLAMA_NUM_CTX = 16384
# Keeps the model loaded between questions (Ollama's default is 5 minutes).
OLLAMA_KEEP_ALIVE = "30m"


async def get_user_llm(user_id: uuid.UUID) -> ChatOllama:
    """The account's chosen Ollama model. Raises AIDisabledError when Ask Parsel is off."""
    settings = await get_ai_settings(user_id)
    if not settings.enabled or not settings.model:
        raise AIDisabledError()
    logger.info("Using Ollama model %s for user=%s", settings.model, user_id)
    # reasoning=False keeps thinking text out of replies and the insight sentence.
    return ChatOllama(
        model=settings.model,
        base_url=ollama_host(),
        num_ctx=OLLAMA_NUM_CTX,
        keep_alive=OLLAMA_KEEP_ALIVE,
        reasoning=False,
        temperature=0,
    )


def _is_retryable_llm_error(error: Exception) -> bool:
    """Return True for transient provider/API failures (429/5xx)."""
    text = str(error).lower()
    # Quota exhaustion (daily/project limits) is not transient in-request.
    # Retrying immediately only creates repeated API traffic.
    non_retryable_quota_markers = (
        "quota exceeded for metric",
        "check your plan and billing",
        "perday",
        "free_tier_requests",
        "daily limit",
    )
    if any(marker in text for marker in non_retryable_quota_markers):
        return False

    status_code = getattr(error, "status_code", None)
    if isinstance(status_code, int) and (status_code == 429 or 500 <= status_code < 600):
        return True

    retryable_markers = (
        "429",
        "too many requests",
        "rate limit",
        "resource exhausted",
        "quota",
        "500",
        "502",
        "503",
        "504",
        "internal server error",
        "service unavailable",
        "gateway timeout",
    )
    return any(marker in text for marker in retryable_markers)


async def ainvoke_with_retry(
    llm: BaseChatModel,
    prompt: str,
    max_attempts: int = 4,
    base_delay_seconds: float = 0.75,
) -> object:
    """Invoke LLM asynchronously with retry for transient 429/5xx failures."""
    last_error: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            return await llm.ainvoke(prompt)
        except Exception as e:  # noqa: BLE001
            last_error = e
            if not _is_retryable_llm_error(e) or attempt == max_attempts:
                raise

            # Exponential backoff with jitter to smooth bursts across requests.
            delay = base_delay_seconds * (2 ** (attempt - 1)) + random.uniform(0, 0.4)
            logger.warning(
                "Transient LLM error on attempt %d/%d. Retrying in %.2fs: %s",
                attempt,
                max_attempts,
                delay,
                e,
            )
            await asyncio.sleep(delay)

    # Defensive fallback; loop should either return or raise.
    if last_error is not None:
        raise last_error
    raise RuntimeError("Unexpected LLM invocation failure without exception.")
