import { useNavigate } from "react-router-dom";

import { AiSettings } from "@/components/settings/AiSettings";
import { SetupLayout } from "@/components/setup/SetupLayout";
import { Button } from "@/components/ui/button";

const FINISH_PATH = "/overview?welcome=1";

export function SetupAiPage(): JSX.Element {
  const navigate = useNavigate();

  function finish(): void {
    navigate(FINISH_PATH, { replace: true });
  }

  return (
    <SetupLayout
      title="Turn on Ask Parsel?"
      description="Optional. Everything else in Parsel works without it. Ask Parsel runs on this computer with Ollama, so your data stays here."
      columnClassName="max-w-4xl"
      hint="You can change this any time in Settings."
      actions={
        <>
          <Button type="button" variant="outline" onClick={finish}>
            Skip
          </Button>
          <Button type="button" onClick={finish}>
            Finish
          </Button>
        </>
      }
    >
      <div className="mt-3 border border-parsel-border bg-parsel-surface p-6">
        <AiSettings />
      </div>
    </SetupLayout>
  );
}
