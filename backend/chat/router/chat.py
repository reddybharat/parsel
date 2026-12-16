from fastapi import APIRouter, Depends, HTTPException

from auth.deps import get_current_user
from auth.models import User
from chat.agent.graph import exit_thread, resume_turn, start_turn
from chat.agent.replies import AI_OFF_REPLY, TECHNICAL_ERROR_REPLY
from chat.ai_settings import AiSettings, OllamaStatus, get_ai_settings, list_ollama_models, update_ai_settings
from chat.exceptions import AISettingsError, UnknownThreadError
from chat.schemas import AiSettingsUpdate, ChatExitRequest, ChatInvokeRequest, ChatResumeRequest
from common.logger import get_logger

router = APIRouter(prefix="/chat", tags=["chat"])
logger = get_logger(__name__)


def _handle_chat_error(
    exc: Exception,
    *,
    log_label: str,
    server_detail: str,
) -> None:
    if isinstance(exc, UnknownThreadError):
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if isinstance(exc, ValueError):
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    logger.exception("%s: %s", log_label, exc)
    raise HTTPException(status_code=500, detail=server_detail) from exc


async def _require_ai_on(user: User) -> None:
    if not (await get_ai_settings(user.id)).enabled:
        raise HTTPException(status_code=403, detail=AI_OFF_REPLY)


@router.get("/settings")
async def chat_settings(current_user: User = Depends(get_current_user)) -> AiSettings:
    return await get_ai_settings(current_user.id)


@router.put("/settings")
async def chat_settings_update(
    body: AiSettingsUpdate,
    current_user: User = Depends(get_current_user),
) -> AiSettings:
    try:
        return await update_ai_settings(current_user.id, enabled=body.enabled, model=body.model)
    except AISettingsError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/models")
async def chat_models(current_user: User = Depends(get_current_user)) -> dict[str, OllamaStatus]:
    return {"ollama": await list_ollama_models()}


@router.post("/invoke")
async def chat_invoke(
    body: ChatInvokeRequest,
    current_user: User = Depends(get_current_user),
) -> dict:
    await _require_ai_on(current_user)
    try:
        reply, thread_id = await start_turn(body.message, user_id=current_user.id)
        return {"reply": reply, "thread_id": thread_id}
    except HTTPException:
        raise
    except Exception as exc:
        _handle_chat_error(
            exc,
            log_label="Chat invoke failed",
            server_detail=TECHNICAL_ERROR_REPLY,
        )


@router.post("/resume")
async def chat_resume(
    body: ChatResumeRequest,
    current_user: User = Depends(get_current_user),
) -> dict:
    await _require_ai_on(current_user)
    try:
        reply = await resume_turn(body.thread_id, body.message, user_id=current_user.id)
        return {"reply": reply, "thread_id": body.thread_id}
    except HTTPException:
        raise
    except Exception as exc:
        _handle_chat_error(
            exc,
            log_label="Chat resume failed",
            server_detail=TECHNICAL_ERROR_REPLY,
        )


@router.post("/exit")
async def chat_exit(
    body: ChatExitRequest,
    current_user: User = Depends(get_current_user),
) -> dict:
    try:
        await exit_thread(body.thread_id, user_id=current_user.id)
        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as exc:
        _handle_chat_error(
            exc,
            log_label="Chat exit failed",
            server_detail="Sorry, couldn't end the chat session due to a technical error.",
        )
