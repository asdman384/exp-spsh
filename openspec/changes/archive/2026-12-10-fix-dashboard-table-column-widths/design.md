# Design

## Context

- The dashboard renders `<expenses-table [showDateCol]="false" [draggable]="true">` (`src/modules/dashboard/dashboard/dashboard-page.container.html`). Its visible columns are `category`, `amount`, `comment` (only when some row has a comment), and `isInDebt` (only when some row is in debt).
- The table (`src/shared/components/expenses-table/`) is a Material `mat-table` with `width: 100%` and the default automatic table layout. Column widths come from the content of all rows. Only `.mat-column-select` (32 px) and the inner `.amount-value` span (58 px) have explicit widths. `.mat-column-amount` reads `--exp-table-amount-column-min-width`, but no file sets it.
- The comment cell already clamps to two lines (`.line-clamp`) and shows the full text in a `matTooltip`.
- The same component renders the Statistics month summary (`summaryMonthLabel` set) and the category entries table (`date`, `amount`, `comment`). These must not change (see `specs/dashboard-expense-table/spec.md`).
- The E2E target viewport is 425 × 896. Material table cells have 16 px horizontal padding; the dashboard sets the first and last column padding to 16 px through `--exp-table-first-col-padding-left` / `--exp-table-last-col-padding-right`.

## Goals / Non-Goals

**Goals:**

- Column boundaries in the dashboard table do not move when rows change, while the set of visible columns stays the same.
- The Category column never changes width, also when the Comment or Debt column appears.

**Non-Goals:**

- No change to the rules that show or hide columns.
- No change to the Statistics tables.
- No change to row height behavior beyond what wrapping of long text causes.

## Decisions

1. **Opt-in boolean input `fixedLayout` on `ExpensesTableComponent` (default `false`).** It binds `[class.fixed-layout]="fixedLayout()"` on the `<table>`. The dashboard passes `[fixedLayout]="true"`.
   - Alternative: style the table from the dashboard SCSS with `::ng-deep`. Rejected: it breaks view encapsulation and hides the contract from the component API.
   - Alternative: apply the fixed layout in every non-summary table. Rejected: the Statistics category entries table has a Date column and different content, and the spec keeps Statistics unchanged.

2. **`table-layout: fixed` with explicit widths on all columns except Comment.** In `.fixed-layout`:
   - `table-layout: fixed;`
   - `.mat-column-category { width: var(--exp-table-category-column-width, 128px); }`
   - `.mat-column-amount { width: var(--exp-table-amount-column-width, 96px); }`
   - `.mat-column-isInDebt { width: var(--exp-table-debt-column-width, 64px); }`
   - `.mat-column-select` keeps its 32 px width.
   - `.mat-column-comment` has no width, so it takes the remaining width. When the Comment column is not shown, the last visible column takes the remaining width; the Category width stays the same because it is explicit.
   - With fixed layout the browser reads widths from the first row (the header row). The `mat-column-*` classes are on both `th` and `td`, so the same rules apply.
   - Alternative: percentage widths. Rejected by the user in favor of a fixed layout.
   - Alternative: `min-width`/`max-width` on cells with automatic layout. Rejected: automatic layout ignores `max-width` on table cells, so columns can still move.
   - The start values (128 / 96 / 64 px) fit the 425 px viewport: 425 − 128 − 96 − 64 = 137 px for Comment. The custom properties let the dashboard tune the values without a component change. Confirm the values during the visual check at 425 × 896.

3. **Long text wraps inside the fixed column.** In `.fixed-layout`, category and comment cells use `overflow-wrap: anywhere` so that a long word without spaces wraps instead of overflowing. The comment keeps its existing two-line clamp and tooltip. The amount cell keeps `.column-amount-container`; on the dashboard there is no share or delta, so only the 58 px amount span is inside the 96 px column.

4. **Tests run in the real headless Chromium of the Vitest runner.** A component test can read `getBoundingClientRect().width` of the Category header cell before and after it adds a row with a long category name and a long comment, and compare the values. A second test checks that the class is absent by default.

## Risks / Trade-offs

- [A very long category name makes its row taller after it wraps] → Accepted: the row height changes only for that row; the column boundaries do not move, which is the goal.
- [A large amount such as `1 234 567,89` is wider than the 58 px amount span] → The existing behavior of the span does not change; the 96 px column keeps the boundary fixed. If the visual check shows overflow, increase `--exp-table-amount-column-width` on the dashboard.
- [The Comment column gets narrower when the Debt column appears] → Accepted by the user; this is out of scope (see proposal.md).
- [Drag-to-delete uses the row width] → The row width does not change (`width: 100%`), so the drag placeholder and threshold are not affected.

## Migration Plan

No data or state migration. Ship as a `patch` version. Rollback: remove `[fixedLayout]="true"` from the dashboard template.
