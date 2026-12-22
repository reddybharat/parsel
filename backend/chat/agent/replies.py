"""User-facing reply extraction for the chat agent graph."""

import httpx
import ollama
from langchain_core.messages import AIMessage

from chat.exceptions import AIDisabledError

TECHNICAL_ERROR_REPLY = (
    "Sorry, couldn't process your request due to a technical error. Please try again later."
)
AI_OFF_REPLY = "Ask Parsel is off. Turn it on in Settings."
OLLAMA_DOWN_REPLY = "Ollama isn't running. Restart Parsel or start Ollama, then ask again."
MODEL_NO_TOOLS_REPLY = "This model can't run queries. Pick another model in the chat header."
MODEL_MISSING_REPLY = "This model isn't installed. Pick another model in the chat header."


def reply_for_error(exc: Exception) -> str:
    """User-facing reply for an agent failure."""
    if isinstance(exc, AIDisabledError):
        return AI_OFF_REPLY
    # The ollama client raises ConnectionError for plain calls and httpx.ConnectError while streaming.
    if isinstance(exc, (ConnectionError, httpx.ConnectError)):
        return OLLAMA_DOWN_REPLY
    if isinstance(exc, ollama.ResponseError):
        if "does not support tools" in str(exc).lower():
            return MODEL_NO_TOOLS_REPLY
        if exc.status_code == 404:
            return MODEL_MISSING_REPLY
    return TECHNICAL_ERROR_REPLY


def final_user_reply(messages: list) -> str:
    """Last non-tool-call AI message text for the user-facing reply."""
    ai_messages = [
        m
        for m in messages
        if isinstance(m, AIMessage)
        and m.content
        and not getattr(m, "tool_calls", None)
    ]
    if ai_messages:
        return ai_messages[-1].text
    return "I wasn't able to process that request. Could you try rephrasing your question?"


def reply_from_invoke_result(result: dict) -> str:
    """Read the reply from a graph ainvoke result that paused at wait_user."""
    interrupts = result.get("__interrupt__") or []
    if not interrupts:
        raise ValueError("Graph did not interrupt with a reply")

    value = interrupts[0].value
    if isinstance(value, dict) and value.get("reply"):
        return str(value["reply"])

    raise ValueError("Graph did not interrupt with a reply")
