## TL;DR

- Expose each successful outbox write through `confirmed$`. Keep `sent$` as the single end-of-pass notification.
- Transfer the row at remote acknowledgement. IndexedDB cleanup may finish later.
- Bind saved rows to the Dashboard workbook, person, and calendar range. A confirmation immediately cancels the older read.
- A successful current read replaces the array in sheet order. A failed current read clears the array and reports the existing error.

## Reference

[Task requirements](requirements.md)

## Design Decisions

1. **Confirmation boundary.** In the success branch at `src/services/outbox/outbox.service.ts:282`, add the existing localId to sessionSent, remove the visible queue entry and emit its full OutboxRecord synchronously, before awaiting local removal. A cleanup retry emits nothing. Filter all published storage snapshots against sessionSent. Continue using unfiltered storage reads for cleanup and drain selection. Different localIds with identical expense fields represent separate purchases.
2. **Selection ownership.** ExpensesService keeps the last normalized Dashboard selection (spreadsheetId, numeric sheetId, from and to). Compare dates by time value. The view model supplies the selected person and day on entry and change, and clears the selection when no person or workbook exists. The root ExpensesService subscribes to spreadsheetIdSelector and clears its active key when the workbook changes, even while the Dashboard is unmounted. Invalidate the previous selection immediately, including while offline or away on Setup. On entry into a new workbook use its selected person. A same-key reload keeps the displayed list until its result arrives. A key change clears saved rows before reading.
3. **Request lifetime.** Use outer RxJS switchMap for every selection/load intent, including clearing the selection. Inside it, listen to online$ for the active selection and switch to its HTTP read on online emissions. Preserve the existing offline wait and reconnect reload. Within each HTTP subscription use takeUntil on matching confirmations. Unsubscription detaches both success and error handlers immediately. Keep the online listener alive on confirmation. Finalize the cancelled read before starting a replacement, balancing the read's local and store loading flags even if no replacement starts yet. Only a current error clears saved rows and invokes `reportFailure('loadExpenses$', this.store)`. That helper releases global loading on error. Use the finalizer for local loading on all exits and for global loading on success or cancellation only.
4. **Promotion and refresh.** A matching confirmation prepends the original payload expense to the current saved array. The predicate matches workbook, person and expense.date in [from, to). The queued marker enqueuedAt belongs only to the queue projection. A successful pass on the Dashboard reissues the active normalized range exactly once, even when the last sent payload belongs elsewhere. A missing selection or another route skips this refresh. Existing explicit ranges and monthThroughDay semantics remain supported.
5. **Rows and totals.** Keep the view model's combinedRows as the only source for both the table and totals. Queued rows stay above saved rows in reverse outbox order. Daily uses local midnight to next midnight. Month and debt use month start through the selected day inclusive. Keep the totals skeleton during a read and preserve the existing saved/queued delete paths.

## Files to create/modify

| File | Purpose |
|---|---|
| src/services/outbox/outbox.service.ts | Per-write notification and visible queue publication |
| src/modules/dashboard/expenses.service.ts | Selection ownership, scoped cancellation, row transfer and post-pass refresh |
| src/modules/dashboard/dashboard/dashboard-page.view-model.ts | Register and clear the active Dashboard selection |
| src/services/outbox/outbox.service.spec.ts | Serial confirmations, local cleanup and retries |
| src/modules/dashboard/expenses.service.spec.ts | Controlled reads, errors, route and selection changes |
| src/modules/dashboard/dashboard/dashboard-page.view-model.spec.ts | Check intermediate rows and computed totals |
| src/modules/dashboard/dashboard/dashboard-page.container.spec.ts | Adapt service fake for selection clearing and check row styling |
| e2e/tests/authenticated/spending.spec.ts | Hold the refresh open during the existing spending flow |
| knowledge/architecture/write-outbox.md, knowledge/architecture/state-management.md | Event and state contracts |
| knowledge/flows/add-expense.md, knowledge/flows/load-expenses.md | Transfer, range, refresh and error behavior |
| knowledge/constraints/known-issues.md, knowledge/operations/testing.md, knowledge/log.md | Resolve issue 35, update coverage and record the fix |
| package.json, package-lock.json | One patch increment for the shipped fix |

## Test coverage plan

Use the Subject-controlled read pattern from expenses.service.spec.ts:139. Seed A and B. Start an older read, confirm C, and attempt to deliver its success or error in separate cases. Cover both the interval before the pass ends and the interval with the replacement read pending. Check rows, failure actions and loading ownership. Return B, C from the current read to prove wholesale replacement and sheet order. Separately fail a current read and recover on the next success.

Drive the actual confirmation subscription and queue projection together in a Dashboard fixture. Give C and D distinct timestamps and debt amounts of 3 and 5. With no other amounts, the daily, monthly and debt values stay at 8 across both transfers. Include an earlier-day confirmation, out-of-range dates, identical payloads with distinct IDs, failed/retried writes, changed selections, no selection, and a partial pass with successes followed by a failed send. Use deferred route handling for the browser check.

## Visual/UX notes

For A, B and queued C, all three rows stay present. C loses its gray styling and “Not sent yet” marker at acknowledgement. With D still queued, D remains gray above C. The current refresh may then change row order or remove rows according to the response.

## Implementation Chunks

| # | Chunk | Items | Notes |
|---|---|---|---|
| 1 | Outbox acknowledgement | 4 | Defines the service event |
| 2 | Dashboard state and selection | 7 | Consumes the event |
| 3 | Regression checks | 7 | Exercises the complete flow |

### Chunk 1 — Outbox acknowledgement

- [x] Add a private Subject and readonly confirmed$ observable of OutboxRecord beside sent$ at outbox.service.ts:41.
- [x] Publish the success transition per decision 1 before the first cleanup await. Keep retryable, auth and terminal failures on their existing paths.
- [x] Apply the sessionSent exclusion to every storage snapshot used for visible records, including hydration, retry, discard, pass start and pass end. Keep the existing FIFO order and cleanup retry.
- [x] Keep lastSent and its one emission at pass end, including a pass that stops after partial success. Update the service event documentation.

### Chunk 2 — Dashboard state and selection

- [x] In ExpensesService normalize and retain the selection per decision 2. Add a clear-selection operation that cancels pending and active reads and clears saved state. Subscribe to spreadsheetIdSelector in this root service to invalidate the previous workbook while the Dashboard is unmounted. Preserve explicit from/to inputs.
- [x] In DashboardPageViewModel wire initialization, absent selection, person and day changes to the selection operations. Use the current workbook and person on entry, including when a new workbook reuses a numeric sheet ID.
- [x] Replace the read-side exhaustMap at expenses.service.ts:51 with the nested subscription lifetimes in decision 3. Keep the delete pipeline independent. Recheck workbook identity before issuing a reconnect read.
- [x] Subscribe to confirmed$ for promotion using decision 4. Cancel a matching active read in the same synchronous event. Keep same-selection saved rows visible until the current read returns or fails.
- [x] Refresh the active selection from sent$ under the existing Dashboard route check. Replace all saved rows on current success. Clear all saved rows on current failure and dispatch the existing error once.
- [x] Update the listed knowledge articles in present tense, remove the resolved issue 35 entry and record the change in knowledge/log.md.
- [x] Run npm --no-git-tag-version version patch once and check both manifests.

### Chunk 3 — Regression checks

- [x] Extend the outbox spec with per-record and end-of-pass assertions. Delay and fail local removal, retry cleanup, and verify one confirmation and no visible reappearance. Exercise failed write followed by successful retry.
- [x] In the expenses service spec exercise each stale-success and stale-error timing in the coverage plan. Verify the replacement request starts immediately, its loading state survives late events, and its result replaces the entire list.
- [x] Cover same-key refresh, switched person/day/workbook, empty selection, offline switch and reconnect, and post-pass route gating. Switch workbooks with the Dashboard unmounted and deliver the old response. Adapt the superseded expectations for failure and last-sent reload while retaining their failure-message, normalized-range and route coverage.
- [x] Exercise current-read failure with saved and queued expenses, including a promoted expense. Verify the error, disappearance of all saved rows, retention of the queue, and recovery on the next successful read.
- [x] In Dashboard specs assert C, A, B during a held refresh, gray-to-saved styling, D above confirmed C, exactly-once totals and the earlier-day debt case. Check distinct IDs with identical payloads. Update affected fakes and retain totals-loading coverage.
- [x] In the existing signed-in spending scenario wait for initial reads, intercept and hold the next Dashboard gviz read, assert the row appears once as saved, then release the response and verify the row and saved values again. Release the gate during teardown on failure.
- [x] Run lint, type checking, and the production build. Skip unit test execution, the authenticated Playwright run, and browser inspection at the user's request.

## Verification results

- The pre-run health check is disabled. The project has no ADLC health-check configuration.
- `node scripts/harness.mjs --lint --typecheck` passed for application, unit spec, and E2E sources.
- `node scripts/harness.mjs --build` passed with CSS size and `p-retry` CommonJS warnings.
- Prettier on changed TypeScript files and `git diff --check` passed.
- Unit test execution, the authenticated Playwright run, and browser inspection were skipped at the user's request.
