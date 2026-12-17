---
type: Flow
title: Add an expense
description: From the dashboard form through the write outbox to a row inserted at the top of a data sheet, and the targeted re-read that follows.
tags: [flow, expense, write, sheets]
status: stable
generated: { by: claude_code/claude-opus-5-5, at: 2026-09-27T00:00:00Z }
sources:
  - id: page
    resource: ../../src/modules/dashboard/dashboard/dashboard-page.container.ts
    title: DashboardPageContainer
  - id: vm
    resource: ../../src/modules/dashboard/dashboard/dashboard-page.view-model.ts
    title: DashboardPageViewModel
  - id: html
    resource: ../../src/modules/dashboard/dashboard/dashboard-page.container.html
    title: Dashboard form template
  - id: hooks
    resource: ../../src/modules/dashboard/dashboard/dashboard-dev-hooks.ts
    title: Dashboard development hooks
  - id: amount
    resource: ../../src/modules/dashboard/dashboard/parse-amount.ts
    title: Amount expression parser
  - id: expenses
    resource: ../../src/modules/dashboard/expenses.service.ts
    title: ExpensesService.add
  - id: svc
    resource: ../../src/services/spreadsheet/spreadsheet.service.ts
    title: SpreadsheetService.addExpense
  - id: outbox
    resource: ../../src/services/outbox/outbox.service.ts
    title: OutboxService
---

# The form

A Signal Forms form (`@angular/forms/signals`) over one `expenseModel` signal
`{ date, sheet, amount, category, comment, isInDebt }` owned by the page-scoped
`DashboardPageViewModel`. The component owns form validation and display bindings.[^page][^vm] `required()` applies to
`date`, `sheet`, `amount`, `category`. Controls other than the amount text draft bind with `[formField]`:[^html]

- `date` — Material datepicker (`touchUi`, readonly input, minimum 1 January of the year when the page is created);
- `sheet` — person select, labelled `title.split('_')[1]`;
- `amount` — text input with a decimal keyboard hint and no currency suffix;
  `category` — select over store categories;
- `comment` — autosizing textarea with a clear icon; `isInDebt` — checkbox.

The Date field has a transparent swipe button over it. A horizontal gesture of at least
40 CSS pixels, with horizontal distance greater than vertical distance, runs a wave and changes the date.
A swipe to the right subtracts one local calendar day from the selected date;
a swipe to the left adds one. The left arrow key subtracts one day; the right arrow key adds one.
The handler calls `changeDate`, which logs the date, sets its hours and minutes to the
current local time, and loads expenses for the selected person. The swipe handler does not
check the calendar minimum. Swipes do not open the calendar. A tap opens the calendar.
Vertical gestures can scroll the page.
The wave has zero duration when the user requests reduced motion.[^page][^html]

In development builds (`isDevMode()`), the dashboard registers `window.expDev.dashboard`
for scripted date changes, for example from the DevTools MCP `evaluate_script` tool:
`prev()`, `next()`, `shift(days)`, `setDate('YYYY-MM-DD')`, and `date()`. Each call
returns the selected date as `YYYY-MM-DD`. `prev`, `next`, and `shift` use the same path
as a swipe, including the wave. `setDate` uses the calendar path. The hooks are removed
when the dashboard is destroyed. Production builds do not register them.[^hooks]

`sheet`, `amount`, and `category` are typed `| null`, not `| undefined`: Signal Forms treats
an `undefined`-able value as an optional field, which breaks `[formField]` and `required()`.
A static `required` attribute cannot coexist with `[formField]` (`NG8022`), so Material's
asterisk is shown only for the standalone amount input.

The amount input uses standalone `ngModel` for its text draft. It accepts `,` and `.` as
decimal separators and `+` for addition, such as `12+7,5`. On blur it displays the numeric
result. Each edit sets the numeric amount in `expenseModel`, so Enter also saves the sum.
Empty, malformed, or non-finite values set the amount to `null` and prevent submission.
The form reset clears the text draft. Parsing does not execute expressions.
The amount field uses the default Material subscript sizing; the app sets no sizing
override. Empty input shows `Enter #`; an invalid expression shows `Use 12 or 12+7,5`.
The parser accepts signed decimal terms and zero, permits addition only, and rounds the
result to 15 significant digits.
A decimal keyboard may require a layout switch
to type `+`.[^page][^html]

- When the category list is empty, the select shows a **"Click to Load"** option that
  dispatches `loadCategories`; normally the list comes from localStorage.
- A new Dashboard page starts with the current local date and time. Submit uses the stored
  form date, even after midnight, and reset keeps that date and the selected person.
- A visible `visibilitychange` event starts a five-minute debounce. When it fires, a form
  date on a different local day becomes the current date and time, and the selected
  person's month through today reloads. This also replaces a manually selected day.
  Hidden events do not cancel the pending debounce.
- The page has no automatic/selected date mode and no Yesterday button.

The [voice note](voice-recording.md) button after **Add Expense** is a second entry point: it
never submits the form, but each expense Gemini recognizes goes to the same
`ExpensesService.add`, so everything below applies to it too.

# Steps

1. `onSubmit` prevents native submit, returns unless the form is valid, and calls
   `DashboardPageViewModel.saveExpense()`, which calls `ExpensesService.add(sheet.id, expense)`
   and resets the model while retaining date and sheet. The component resets form interaction state
   and the `NgForm` submitted state, so the empty Amount field is pristine and shows no error.
2. `add` never calls Google. It calls `OutboxService.add`, which builds a pending
   `OutboxRecord` (`attempts: 0`, the five expense fields, the current spreadsheet id), so
   **every** expense goes through the [write outbox](../architecture/write-outbox.md).[^expenses]
3. `OutboxService` persists the record to IndexedDB, announces "Expense saved on this
   device…", and starts a drain pass. The pass sends only when online, signed in, and a
   spreadsheet is selected; otherwise the record waits for the next trigger.[^outbox]
4. The drain sends through `SpreadsheetService.addExpense`, **one `:batchUpdate`**:[^svc]
   - `insertDimension` ROWS `[0, 1)`, `inheritFromBefore: false`;
   - `updateCells` at row 0, `fields: 'userEnteredValue'`, with the five cells from
     `toExpenseCells` ([row mapping](../domain/expense.md#row-mapping)).
5. On each acknowledgement (`OutboxService.confirmed$`), the outbox removes the visible
   queue record before local cleanup. `ExpensesService` prepends its expense to the saved list
   when it matches the active workbook, person, and date range.
6. When a pass has sent at least one record (`OutboxService.sent$`) and the router is on
   `/dashboard`, `ExpensesService` reloads the active selection ([load expenses](load-expenses.md)).

# Outcomes

| Path                                          | User sees                                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| queued, then sent                             | a grey row after persistence that takes on saved styling at acknowledgement, with a single contribution to each applicable total |
| queued, cannot send yet (offline, signed out) | the announcement, outbox badge, and grey row in the selected Dashboard scope                       |
| send fails `retryable`/`auth`                 | stays pending; retried on the next trigger                                                         |
| send fails `terminal`                         | failure notice with Retry / Discard                                                                |
| outbox cannot persist (no IndexedDB)          | toast "Couldn't save that expense. Please try again."                                              |

The form resets before persistence completes, so an entry that cannot be persisted must be retyped. A
queued expense appears in the Dashboard list and applicable totals after local persistence.
This applies to form and voice entries. Pending and failed records remain visible for the
selected spreadsheet, person, and day. Earlier days in the month contribute only to monthly
and debt totals. A local discard removes the contribution. The refresh replaces the saved
list with the rows in sheet order. Statistics reads saved rows separately.[^vm]

The date is written as local wall-clock time; a queued expense is converted at send time
([known issues](../constraints/known-issues.md) #27).

[^html]: Dashboard form template

[^page]: DashboardPageContainer

[^expenses]: ExpensesService.add

[^svc]: SpreadsheetService.addExpense

[^outbox]: OutboxService

[^vm]: DashboardPageViewModel

Receipt photos use an [editable draft](receipt-recognition.md). Explicit confirmation sends each accepted expense through the same outbox path.
