import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { LatticeLoader } from "@/components/ui/lattice-loader";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_OLLAMA_MODEL,
  aiModelsQueryOptions,
  aiSettingsQueryOptions,
  useUpdateAiSettings,
} from "@/lib/aiSettingsQuery";
import { cn } from "@/lib/utils";

const NUDGE_CLASS = "border-l-2 border-amber-600 bg-parsel-soft px-2.5 py-2 text-xs leading-relaxed dark:border-amber-400";
const CODE_CLASS = "bg-parsel-soft px-1 font-mono text-parsel-text";

function StatusDot({ on }: { on: boolean }): JSX.Element {
  return (
    <span
      aria-hidden
      className={cn("mr-1.5 inline-block size-[7px]", on ? "bg-parsel-inflow" : "border border-parsel-muted")}
    />
  );
}

/** Ask Parsel on/off and local Ollama status; shared by onboarding and Settings. The model is picked in Chat. */
export function AiSettings(): JSX.Element {
  const descriptionId = useId();
  const settings = useQuery(aiSettingsQueryOptions());
  const models = useQuery(aiModelsQueryOptions());
  const update = useUpdateAiSettings();

  const enabled = settings.data?.enabled ?? false;
  const ollama = models.data?.ollama;
  const modelCount = ollama?.models.length ?? 0;

  let status: React.ReactNode = "Checking Ollama…";
  let nudge: React.ReactNode = null;
  if (models.isError) {
    status = "Couldn't check Ollama.";
  } else if (ollama && !ollama.running) {
    status = (
      <>
        <StatusDot on={false} />
        Not found on this computer
      </>
    );
    nudge = (
      <ol className={cn(NUDGE_CLASS, "list-decimal pl-6")}>
        <li>
          Run setup again and answer <b>Y</b> to “Set up local AI”. Or install Ollama from{" "}
          <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className="font-semibold text-parsel-primary underline underline-offset-2">
            ollama.com
          </a>{" "}
          and run <code className={CODE_CLASS}>ollama pull {DEFAULT_OLLAMA_MODEL}</code>.
        </li>
        <li>Restart Parsel: close the Parsel window and run start again. Parsel starts Ollama for you.</li>
      </ol>
    );
  } else if (ollama && modelCount === 0) {
    status = (
      <>
        <StatusDot on />
        Running · no models yet
      </>
    );
    nudge = (
      <p className={NUDGE_CLASS}>
        Download the recommended model (about 4 GB) in a terminal:{" "}
        <code className={CODE_CLASS}>ollama pull {DEFAULT_OLLAMA_MODEL}</code>, then Refresh.
      </p>
    );
  } else if (ollama) {
    status = (
      <>
        <StatusDot on />
        Running · {modelCount} {modelCount === 1 ? "model" : "models"} installed
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-start justify-between gap-4">
        <p id={descriptionId} className="max-w-[62ch] text-xs text-parsel-muted">
          Ask questions about your ledger and get a one-line monthly insight on Overview. Off until you turn it on, for
          this account only.
        </p>
        <Switch
          checked={enabled}
          disabled={settings.isPending || update.isPending}
          onCheckedChange={(checked) => update.mutate({ enabled: checked })}
          aria-label="Ask Parsel"
          aria-describedby={descriptionId}
        />
      </div>

      {update.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {update.error.message}
        </p>
      ) : null}

      <div className="flex flex-col gap-2 border border-parsel-border px-3.5 py-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <b className="text-[11px] font-semibold uppercase tracking-[0.08em]">On this computer · Ollama</b>
          <span className="border border-parsel-inflow px-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-parsel-inflow">
            Recommended
          </span>
          <span className="text-[11px] text-parsel-muted">· nothing leaves this computer</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-parsel-muted">
          <span role="status">{status}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={models.isFetching}
            onClick={() => void models.refetch()}
          >
            {models.isFetching ? <LatticeLoader /> : <RotateCw aria-hidden />}
            Refresh
          </Button>
        </div>
        {nudge}
      </div>

      <p className="text-xs text-parsel-muted">
        {enabled && settings.data?.model ? (
          <>
            Using <b className="font-semibold text-parsel-text">{settings.data.model}</b> (on this computer). Change the
            model in Chat.
          </>
        ) : (
          "You'll pick the model in Chat."
        )}
      </p>
    </div>
  );
}
