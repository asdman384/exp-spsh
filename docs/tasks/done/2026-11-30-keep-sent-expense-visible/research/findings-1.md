**Requirements summary**

On each successful write, move the expense from the visible queue to the front of the saved list when the workbook, person, and loaded date range match. Preserve its timestamp and count it once. After a successful pass, refresh the active selection once. Only the current read may replace or clear the saved list. Failed writes retain their queue state.

**Wireframes**

None referenced.

**Knowledgebase**

The project has no configured `kbIndexPath`. Relevant project documents include `knowledge/flows/load-expenses.md`, `knowledge/flows/add-expense.md`, `knowledge/architecture/write-outbox.md`, and `knowledge/log.md`.

**Existing patterns**

- `src/services/outbox/outbox.service.ts:282` records each remote success in `sessionSent` before awaiting local removal. Line 289 removes the visible record. This is the synchronous transfer point. Line 346 emits `sent$` once after any successful pass. Line 244 retries local cleanup without repeating the remote write.
- `src/services/outbox/outbox.service.ts:104`, `:141`, `:158`, `:222`, and `:336` republish storage snapshots. A successful record can reappear if local removal fails. Exclude session-confirmed IDs when publishing snapshots, while retaining the record in storage for cleanup.
- `src/modules/dashboard/expenses.service.ts:32` owns the saved list and totals-loading signal. Lines 41–61 wait for connectivity, use `exhaustMap`, and replace the saved array on success. Lines 67–74 refresh from the last sent payload. Line 128 builds the half-open local calendar range.
- `src/modules/dashboard/dashboard/dashboard-page.view-model.ts:61` filters the queue by workbook and person. Lines 68–102 combine reversed queued rows and saved rows, then filter and total them. Lines 112–119, 150–166 cover initial, person, and date selections. Line 183 distinguishes queued rows through `enqueuedAt`. A confirmed row can reuse `record.payload.expense` directly.
- `src/services/spreadsheet/spreadsheet.service.ts:340` applies inclusive `from` and exclusive `to` and returns rows in response order. The read uses the service’s workbook ID at line 352. `src/@state/app.selectors.ts:11` exposes the selected workbook ID.
- `src/@state/report-failure.ts:17` supplies the existing load failure message. Line 23 releases global loading.
- `src/modules/dashboard/expenses.service.spec.ts:110` protects explicit ranges. Lines 151 and 229 assert the previous failure and refresh behavior. `src/modules/dashboard/dashboard/dashboard-page.view-model.spec.ts:321` covers queue ordering, line 338 covers workbook and calendar filters, and line 394 checks only the end state after reload. `src/services/outbox/outbox.service.spec.ts:625` covers pass notifications. `e2e/tests/authenticated/spending.spec.ts:55` exercises offline reconnect and exactly-once sync.

**Open gaps**

- A newer-load `switchMap` alone leaves a window between the first successful write and pass completion. Invalidate the in-flight read synchronously on confirmation and selection change, including while offline. Stale success, failure, and finalization must have no effect on current rows, error reporting, or loading. Test both outcomes before the post-pass refresh starts and while it is pending.
- Saved rows have no workbook or person field. Bind the list to a selection, invalidate prior selections even when workbook IDs change with the same numeric person ID, and prevent retained rows from showing under the new selection.
- Two existing tests explicitly assert superseded behavior. The project requires explicit permission to delete or overwrite working tests. Preserve supported legacy coverage and flag any incompatible assertion requiring authorization at implementation time.
