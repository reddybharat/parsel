"""Ask Parsel per-account settings on the real throwaway DB: defaults, the off gate, Ollama down,
preference isolation, building the model and error replies. Live Ollama checks skip when it isn't running."""

import uuid

import httpx
import ollama
import pytest
from langchain_core.messages import HumanMessage
from langchain_ollama import ChatOllama
from sqlalchemy import delete

from auth.models import User
from auth.security import create_access_token
from auth.service import update_me
from chat.agent.graph import _get_graph, resume_turn, start_turn
from chat.agent.llm import OLLAMA_NUM_CTX, get_user_llm
from chat.agent.replies import (
    AI_OFF_REPLY,
    MODEL_MISSING_REPLY,
    MODEL_NO_TOOLS_REPLY,
    OLLAMA_DOWN_REPLY,
    TECHNICAL_ERROR_REPLY,
    reply_for_error,
)
from chat.ai_settings import AiSettings, get_ai_settings, list_ollama_models, ollama_host
from chat.exceptions import AIDisabledError
from common.database import get_connection
from main import app

pytestmark = pytest.mark.anyio

# Nothing listens on the discard port, so the Ollama client fails to connect straight away.
CLOSED_OLLAMA_HOST = "http://127.0.0.1:9"


@pytest.fixture
async def user_id():
    uid = uuid.uuid4()
    async with get_connection() as session:
        session.add(User(id=uid, username=f"ai-{uid}", email=f"{uid}@example.com", password_hash="x"))
    yield uid
    async with get_connection() as session:
        await session.execute(delete(User).where(User.id == uid))


@pytest.fixture
async def api(user_id):
    token = create_access_token(user_id=user_id, email=f"{user_id}@example.com", username=f"ai-{user_id}")
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        yield client


@pytest.fixture
def ollama_down(monkeypatch):
    monkeypatch.setenv("OLLAMA_HOST", CLOSED_OLLAMA_HOST)


async def _turn_on_directly(user_id: uuid.UUID, model: str = "qwen3.5:4b") -> None:
    await update_me(user_id, preferences={"ai": {"enabled": True, "model": model}})


async def test_new_account_has_ai_off_and_chat_is_refused(user_id, api):
    assert await get_ai_settings(user_id) == AiSettings(enabled=False, model=None)
    assert (await api.get("/chat/settings")).json() == {"enabled": False, "model": None}

    invoke = await api.post("/chat/invoke", json={"message": "How much did I spend?"})
    assert invoke.status_code == 403
    assert invoke.json()["detail"] == AI_OFF_REPLY
    resume = await api.post("/chat/resume", json={"thread_id": f"{user_id}:t", "message": "Hi"})
    assert resume.status_code == 403


async def test_turning_on_with_ollama_down_is_refused(api, ollama_down):
    models = (await api.get("/chat/models")).json()
    assert models == {"ollama": {"running": False, "models": []}}

    on = await api.put("/chat/settings", json={"enabled": True})
    assert on.status_code == 400
    assert on.json()["detail"] == "Start Ollama and download a model first."

    pick = await api.put("/chat/settings", json={"model": "qwen3.5:4b"})
    assert pick.status_code == 400
    assert pick.json()["detail"] == "That model isn't installed."
    assert (await api.get("/chat/settings")).json() == {"enabled": False, "model": None}


async def test_turning_off_works_with_ollama_down(user_id, api, ollama_down):
    await _turn_on_directly(user_id)

    off = await api.put("/chat/settings", json={"enabled": False})
    assert off.status_code == 200
    assert off.json() == {"enabled": False, "model": "qwen3.5:4b"}
    assert await get_ai_settings(user_id) == AiSettings(enabled=False, model="qwen3.5:4b")


async def test_theme_change_keeps_ai_and_me_hides_it(user_id, api):
    await _turn_on_directly(user_id)

    patched = await api.patch("/auth/me", json={"preferences": {"theme": "dark"}})
    assert patched.status_code == 200
    assert await get_ai_settings(user_id) == AiSettings(enabled=True, model="qwen3.5:4b")

    me = (await api.get("/auth/me")).json()
    assert me["preferences"] == {"theme": "dark"}


async def test_get_user_llm_refuses_when_off_and_builds_chat_ollama_when_on(user_id):
    with pytest.raises(AIDisabledError):
        await get_user_llm(user_id)

    await _turn_on_directly(user_id, model="qwen3.5:9b")
    llm = await get_user_llm(user_id)
    assert isinstance(llm, ChatOllama)
    assert llm.model == "qwen3.5:9b"
    assert llm.num_ctx == OLLAMA_NUM_CTX
    assert llm.reasoning is False
    assert llm.base_url == ollama_host()


def test_reply_for_error_maps_ollama_failures():
    assert reply_for_error(AIDisabledError()) == AI_OFF_REPLY
    assert reply_for_error(ConnectionError("Failed to connect to Ollama")) == OLLAMA_DOWN_REPLY
    assert reply_for_error(httpx.ConnectError("All connection attempts failed")) == OLLAMA_DOWN_REPLY
    assert (
        reply_for_error(ollama.ResponseError("registry.ollama.ai/library/gemma3:latest does not support tools", 400))
        == MODEL_NO_TOOLS_REPLY
    )
    assert reply_for_error(ollama.ResponseError("model 'x' not found", 404)) == MODEL_MISSING_REPLY
    assert reply_for_error(RuntimeError("boom")) == TECHNICAL_ERROR_REPLY


async def test_agent_replies_when_ollama_is_down_and_the_next_message_still_runs(user_id, ollama_down):
    await _turn_on_directly(user_id)

    reply, thread_id = await start_turn("How much did I spend?", user_id=user_id)
    assert reply == OLLAMA_DOWN_REPLY

    # Regression: a failed agent step must not leave the checkpoint stuck on the old question.
    second = await resume_turn(thread_id, "And last month?", user_id=user_id)
    assert second == OLLAMA_DOWN_REPLY
    state = await _get_graph().aget_state({"configurable": {"thread_id": thread_id}})
    humans = [m.content for m in state.values["messages"] if isinstance(m, HumanMessage)]
    assert humans == ["How much did I spend?", "And last month?"]


async def _live_models() -> list[str]:
    status = await list_ollama_models()
    if not status.running:
        pytest.skip(f"Ollama isn't running at {ollama_host()}")
    if not status.models:
        pytest.skip("Ollama has no chat models installed")
    return [m.name for m in status.models]


async def test_live_turn_on_auto_picks_and_answers(user_id, api):
    installed = await _live_models()

    on = await api.put("/chat/settings", json={"enabled": True})
    assert on.status_code == 200
    assert on.json()["enabled"] is True
    assert on.json()["model"] in installed

    reply = await api.post("/chat/invoke", json={"message": "How many transactions do I have?"})
    assert reply.status_code == 200
    assert reply.json()["reply"]
