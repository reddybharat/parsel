import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { SETUP_STEPS, SetupLayout } from "@/components/setup/SetupLayout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { EditableImportRow } from "@/lib/importReview";
import { AddPage } from "@/pages/AddPage";

const PREVIOUS_STEP = SETUP_STEPS[0].path;
const NEXT_STEP = SETUP_STEPS[2].path;

export function SetupImportPage(): JSX.Element {
  const navigate = useNavigate();
  const [imported, setImported] = useState(false);
  const [reviewRows, setReviewRows] = useState<EditableImportRow[]>([]);
  // Where "Leave without them" goes; the dialog is open while it's set.
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);
  const pending = reviewRows.filter((row) => !row.imported).length;

  function leaveTo(path: string): void {
    if (pending > 0) setLeaveTarget(path);
    else navigate(path);
  }

  return (
    <SetupLayout
      title="Import a statement"
      // While reviewing, the table takes the full width and a bounded height (it scrolls inside
      // itself); on phones the page scrolls.
      columnClassName={reviewRows.length > 0 ? "sm:min-h-0" : "max-w-6xl"}
      hint="You can import any time later from the Import tab."
      onBack={() => leaveTo(PREVIOUS_STEP)}
      actions={
        <Button type="button" variant={imported ? "default" : "outline"} onClick={() => leaveTo(NEXT_STEP)}>
          {imported ? "Next" : "Skip"}
        </Button>
      }
    >
      <div className="mt-2 min-h-0 flex-1">
        <AddPage variant="setup" onImported={() => setImported(true)} onReviewRowsChange={setReviewRows} />
      </div>

      <Dialog open={leaveTarget !== null} onOpenChange={(open) => !open && setLeaveTarget(null)}>
        <DialogContent className="max-w-md sm:rounded-none">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-parsel-neutral">
              {pending} row{pending === 1 ? " isn't" : "s aren't"} imported yet. Leave {pending === 1 ? "it" : "them"}?
            </DialogTitle>
            <DialogDescription>
              Leaving clears the rows you haven't imported.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="max-sm:h-11" onClick={() => leaveTarget && navigate(leaveTarget)}>
              Leave without {pending === 1 ? "it" : "them"}
            </Button>
            <Button type="button" className="max-sm:h-11" autoFocus onClick={() => setLeaveTarget(null)}>
              Stay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SetupLayout>
  );
}
