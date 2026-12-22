import { getJson, postJson, putJson } from "./client";
import type { AiModels, AiSettings, AiSettingsUpdate, ChatReply } from "../lib/types";

export function invokeChat(message: string, signal?: AbortSignal) {
  return postJson<ChatReply>("/chat/invoke", { message }, signal);
}

export function resumeChat(threadId: string, message: string, signal?: AbortSignal) {
  return postJson<ChatReply>("/chat/resume", { thread_id: threadId, message }, signal);
}

export function exitChat(threadId: string) {
  return postJson<{ status: string }>("/chat/exit", { thread_id: threadId });
}

export function getAiSettings() {
  return getJson<AiSettings>("/chat/settings");
}

export function putAiSettings(update: AiSettingsUpdate) {
  return putJson<AiSettings>("/chat/settings", update);
}

export function getAiModels() {
  return getJson<AiModels>("/chat/models");
}
