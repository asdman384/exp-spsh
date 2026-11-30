---
type: Flow
title: Load expenses
description: The dashboard read path for the expense table - who triggers it, the date window rules, and the online gate.
tags: [flow, expense, read, gviz, offline]
status: stable
generated: { by: claude_code/claude-opus-5-5, at: 2026-09-23T00:00:00Z }
sources:
  - id: expenses
    resource: ../../src/modules/dashboard/expenses.service.ts
    title: ExpensesService.load
  - id: page
    resource: ../../src/modules/dashboard/dashboard/dashboard-page.view-model.ts
    title: DashboardPageViewModel.expenses
  - id: summary
    resource: ../../src/modules/dashboard/dashboard/dashboard-page.container.html
    title: Dashboard totals
  - id: statsdata
    resource: ../../src/modules/dashboard/statistics/statistics-data.service.ts
    title: Independent Statistics reads
  - id: stats
    resource: ../../src/modules/dashboard/statistics/statistics.container.ts
    title: StatisticsContainer.formChanged
  - id: svc
    resource: ../../src/services/spreadsheet/spreadsheet.service.ts
    title: SpreadsheetService.loadExpenses
---

# Callers

`ExpensesService.load({ sheetId, from?, to? })` fills the saved-expense list.
The list is the service's `expenses` signal; it is not in the NgRx store.[^expenses]

| Caller | Window |
|---|---|
| `DashboardPageViewModel` constructor (if a current sheet exists) | month start through today, inclusive |
| dashboard date change | month start through the selected day, inclusive |
| visible-resume debounce replaces a date on a different day | month start through today, inclusive |
| dashboard person change | month start through the selected day, inclusive |
| `OutboxService.sent$` (only on `/dashboard`) | the active selection's current range |

`load` uses `to` as the selected date, and defaults to today when `to` is absent.
A lone `from` does not set the selected date.
It requests `[month start, selected day + 1 day)` using local midnight boundaries.
Both `from` and `to` must be supplied to preserve a custom range.[^expenses]
Statistics uses its own page-scoped two-month read; see [statistics](statistics.md).

The dashboard combines saved expenses with pending and failed outbox records for the selected
spreadsheet and numeric person ID. No spreadsheet or person means no queued rows. Queued rows
come first in reverse outbox order; saved order stays the same. Its computed daily list
filters these combined rows to the selected local calendar day. It includes all times on that day and excludes entries without a date.[^page]

The summary below the form uses that daily list for its daily total. Month and Debt totals
filter the combined rows from local month start through the selected day. Debt is a signed
subtotal and also contributes to regular totals. Invalid dates are excluded and missing or
non-finite amounts contribute zero. Daily/month totals have two decimals; Debt has up to two.
Formatting uses a decimal point without grouping or currency, and normalizes rounded negative
zero. An overflowing sum displays `Unavailable`. The day label is `Today` for today and `Daily`
otherwise; the month label is the full English month name. Without a selected person, the
summary displays `Select a person to view totals`.[^page]

Each total has a 90 px column with its label above the amount. Daily and monthly amounts use
a 20 px semibold font in a 20 px row. Debt uses smaller gray text. During an expense read,
a skeleton fills each amount's slot. The labels and the table stay in place when the amounts
appear. An empty list displays zero. Offline, the summary uses the available saved and queued
rows until a read starts.[^page][^summary][^expenses]

# Read lifecycle

Each load replaces the previous read intent. A change to the workbook, person, or date range
clears the saved list immediately. A load for the same selection keeps the displayed rows
while it reads. With no person or workbook, the Dashboard clears the selection and cancels
the read. The root service also clears the selection when the workbook changes while the
Dashboard is unmounted.[^expenses]

An offline load waits for connectivity. The active selection reloads on later reconnects.
An outbox confirmation for that selection cancels any current read and prepends the expense
to the saved list. The service still listens for reconnects and reloads once after each pass
with a successful write while the Dashboard is active.[^expenses]

A successful current read replaces the entire saved list in sheet order. On failure of a
current read, the service clears the saved list and reports "Couldn't load your expenses.
Check your connection and try again." Queued rows stay visible under the usual filters.

# The request

A gviz query, not the Sheets REST API ([gviz](../interfaces/gviz-query.md)):[^svc]

```
GET https://docs.google.com/a/google.com/spreadsheets/d/<spreadsheetId>/gviz/tq
    ?gid=<sheetId>&tq=select A, B, C, D, E where D >= date '2026-9-5' [and D < date '2026-9-6']
```

The JSONP-style text is unwrapped with `/setResponse\(({.*})\)/`; rows are parsed by
`fromExpenseGvizRow` ([row mapping](../domain/expense.md#row-mapping)). Empty category or
amount cells become `''`/`0`; a date string that is not `Date(…)` throws and fails the load.

# Caveats

- Date literals have no zero padding (`2026-9-5`); gviz accepts it.
- No paging: a whole month is fetched at once.
- `loadLastExpenses` (`values.get` on `A1:E<n>`) is a separate read used only by
  [delete](delete-expense.md).

[^page]: DashboardPageViewModel.expenses
[^summary]: Dashboard totals below the expense form
[^stats]: StatisticsContainer.formChanged
[^expenses]: ExpensesService.load
[^svc]: SpreadsheetService.loadExpenses
