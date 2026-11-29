import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { SetupLayout } from "@/components/setup/SetupLayout";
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

const NEXT_STEP = "/setup/categories";

export function SetupImportPage(): JSX.Element {
  const navigate = useNavigate();
  const [imported, setImported] = useState(false);
  const [reviewRows, setReviewRows] = useState<EditableImportRow[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pending = reviewRows.filter((row) => !row.imported).length;

  function handleNext(): void {
    if (pending > 0) setConfirmOpen(true);
    else navigate(NEXT_STEP);
  }

  return (
    <SetupLayout
      title="Import a statement"
      // Only the review table needs a bounded height (it scrolls inside itself); on phones the page scrolls.
      columnClassName={reviewRows.length > 0 ? "max-w-6xl sm:min-h-0" : "max-w-6xl"}
      hint="You can import any time later from Import Data."
      actions={
        <Button type="button" variant={imported ? "default" : "outline"} onClick={handleNext}>
          {imported ? "Next" : "Skip"}
        </Button>
      }
    >
      <div className="mt-2 min-h-0 flex-1">
        <AddPage variant="setup" onImported={() => setImported(true)} onReviewRowsChange={setReviewRows} />
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md sm:rounded-none">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-parsel-neutral">
              {pending} row{pending === 1 ? " isn't" : "s aren't"} imported yet. Leave {pending === 1 ? "it" : "them"}?
            </DialogTitle>
            <DialogDescription>
              Rows you haven't imported are only kept on this screen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="max-sm:h-11" onClick={() => navigate(NEXT_STEP)}>
              Leave without {pending === 1 ? "it" : "them"}
            </Button>
            <Button type="button" className="max-sm:h-11" autoFocus onClick={() => setConfirmOpen(false)}>
              Stay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SetupLayout>
  );
}
