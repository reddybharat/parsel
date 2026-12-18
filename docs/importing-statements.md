# Importing statements

Go to **Import Data**, pick the bank, and choose the file your bank gave you.

| Format | Notes |
|---|---|
| Excel (`.xlsx`) | Password-protected files work: Parsel asks for the password. Older `.xls` files aren't supported; open them in Excel and save as `.xlsx`. |
| CSV | The bank's own export, with its usual headers. |
| PDF | Password-protected files work. The PDF must contain text: a scanned image of a statement can't be read. |

**How a statement is read.** Parsel finds the header row by its column names (Date, Narration, Withdrawal, Deposit, Balance and their many spellings), or for a PDF by the layout of each line. It then walks the rows against the statement's running balance. A row whose amount explains the change in balance is marked as a match. If some rows don't match, the review screen says so ("12 of 14 rows match the statement balance") so you can check those rows before saving.

**Categories fill themselves in from your history, without AI.** The bank's narration (`UPI/DR/4123/SWIGGY/YESB/swiggy@ybl`) is reduced to a merchant key (`SWIGGY`). If at least 60% of your past transactions with that merchant share one category, that category is pre-filled. New merchants, or ones you've split across categories, stay blank for you to pick. Interest credits come in as Other Income. Every import and every category fix in the ledger makes the next import better, with nothing to train or schedule.

You still review and edit every row before anything is saved.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/import-review-dark.png">
  <img src="screenshots/import-review.png" alt="Import review table: seven rows from an HDFC CSV with editable date, category, description, debit, credit and method, all ready and selected for import">
</picture>

The code is in [`backend/tracker/bank_import/`](../backend/tracker/bank_import/); [ARCHITECTURE.md](../ARCHITECTURE.md) explains each file.
