# 2026-11-30: Keep Sent Expenses Visible

**Status:** todo
**Priority:**
**Type:** bug
**Module(s):** Dashboard, write outbox
**Owner:** Oleg
**Created:** 2026-11-30

## Description

> сейчас при добавлении расхода запись идет в оутбокс и отображается серой строкой в таблице, затем после успешной отправки они исчезает из таблицы, затем происходит повторная загрузка всех данных за текущий день и последняя отправленная запись снова появляется. Происходит дергание таблицы, сделай так чтобы после успешной отправки модель записи перемещалась в текущие затраты которые заполняются во время прогрузки данных за текущий день, но после повторной загрузки всех данных за текущий день лист просто перезаписывался данными и эффект дергания таблицы должен пропасть.

To reproduce, open the Dashboard, select a person and day, add an expense, and delay the read that follows the successful write. The gray row disappears until the read returns. It should stay visible as a saved row during that interval.

## Functional Requirements

- As each write succeeds, transfer its expense from the visible queue to the front of the saved list for the active spreadsheet, person, and loaded date range. The row loses its gray styling at the transfer. Keep the remaining queued rows above saved rows, newest first.
- Count each expense once in the applicable daily, month, and debt totals throughout the transfer. Keep an unsuccessful write in its existing queue state.
- After a drain pass that sent at least one expense, refresh the active Dashboard selection once. On success, replace the whole saved list with the returned rows in their returned order. On failure of the current read, clear the whole saved list and report the existing load error. Keep queued rows visible under the usual filters.
- A read started before a confirmation or for a previous selection cannot overwrite or clear the current list after the confirmation or selection change.

## Acceptance Criteria

- [ ] Start with saved rows A, B and queue C for the selected day. Observe C, A, B with C gray. Confirm C and hold the refresh open. The table still shows C, A, B with C styled as saved. Return C, A, B and verify the same order and count.
- [ ] Queue expenses C and D for the selected day, each with its own timestamp. When C succeeds, D stays gray above the saved C. When D succeeds, both appear as saved. At each step, the daily and month totals include both amounts exactly once each, as does the debt total if both are debt expenses. One refresh follows the pass.
- [ ] Fail a write and then retry it successfully. Its row stays queued until success and transfers once.
- [ ] Confirm an expense from earlier in the selected month for the same person. Its amount stays in the month total and, if applicable, the debt total. The selected-day table and daily total exclude it.
- [ ] Switch person, spreadsheet, or day while a send is pending. The Dashboard shows only rows for the current selection, and the post-pass read uses that selection even if the last sent record belongs to another person or day.
- [ ] Start a read before confirming C. Deliver its success or error after confirmation while the post-pass refresh is pending. C stays visible. Then return a different saved list from the post-pass refresh and verify that the Dashboard displays those saved rows in sheet order.
- [ ] Fail the current read with both saved and queued expenses present. The Dashboard reports the failure and clears all saved rows, including the newly confirmed row. Queued rows still appear. The next successful read restores the returned saved rows.

## Common sense considerations

- Preserve the expense timestamp when moving the expense to the saved list. Use the existing outbox localId to track retries of the same queued write.
- Use the selected local calendar day for the table and daily total. Use the first day of that month through the selected day, inclusive, for the month and debt totals.
- Keep the existing totals loading display during a read. Verify the calculated totals separately from that display.

## Notes

OutboxService.sent$ emits only the last successful record of a drain pass. The Dashboard needs each confirmation for the row transfer and the end-of-pass signal for the refresh. ExpensesService already replaces the saved list on a successful read. Its current exhaustMap can drop a refresh while an earlier read is in progress.
