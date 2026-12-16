import { useMutation } from "@tanstack/react-query";

import { getAiModels, getAiSettings, putAiSettings } from "@/api/chat";
import { queryClient } from "@/lib/queryClient";
import type { AiSettings, AiSettingsUpdate } from "@/lib/types";

export const DEFAULT_OLLAMA_MODEL = "qwen3.5:4b";

export const aiSettingsQueryKey = ["chat", "settings"] as const;
export const aiModelsQueryKey = ["chat", "models"] as const;

export function aiSettingsQueryOptions() {
  return { queryKey: aiSettingsQueryKey, queryFn: getAiSettings, staleTime: 60_000 };
}

export function aiModelsQueryOptions() {
  return { queryKey: aiModelsQueryKey, queryFn: getAiModels, retry: false, staleTime: 30_000 };
}

/** Saves AI settings; the Overview insight is cached per model, so it refetches too. */
export function useUpdateAiSettings() {
  return useMutation({
    mutationFn: (update: AiSettingsUpdate) => putAiSettings(update),
    onSuccess: (settings: AiSettings) => {
      queryClient.setQueryData(aiSettingsQueryKey, settings);
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "insight"] });
    },
  });
}
