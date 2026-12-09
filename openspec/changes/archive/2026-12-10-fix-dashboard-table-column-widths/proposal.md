# Proposal

## Why

The dashboard expense table uses the browser's automatic table layout. The browser sizes each column from the content of all rows. When the user adds an expense with a longer category name or comment, the Category and Comment columns change width and the table layout shifts. This shift is distracting on a phone, where the user adds expenses one after another.

## What Changes

- The dashboard expense table uses a fixed column layout. The Category column has a static width. The Comment column fills the remaining width. The Amount and Debt columns also have static widths, so that the Comment width does not depend on the amount text.
- Long text stays inside its column. A long category name wraps. A long comment wraps and keeps the current two-line clamp.
- The shared `<expenses-table>` component gets an opt-in input for the fixed layout. Only the dashboard turns it on. The Statistics tables keep their current content-based layout.
- Out of scope: the rule that shows the Comment and Debt columns only when some row has data does not change. When the first row with a comment or a debt appears, that column still appears, and the Comment column can become narrower when the Debt column appears. The Category column width stays the same in all cases.

## Capabilities

### New Capabilities

- `dashboard-expense-table`: how the dashboard expense table lays out its columns, so that adding, removing, or changing rows does not move the column boundaries.

### Modified Capabilities

None. `openspec/specs/` has no capabilities yet.

## Impact

- `src/shared/components/expenses-table/expenses-table.component.ts`, `.html`, `.scss`: a new boolean input and a class binding that apply `table-layout: fixed` and column widths.
- `src/shared/components/expenses-table/expenses-table.component.spec.ts`: tests for the new input.
- `src/modules/dashboard/dashboard/dashboard-page.container.html`: turns on the fixed layout.
- `knowledge/interfaces/expenses-table-component.md` and `knowledge/log.md`: document the new input and layout.
- `package.json` / `package-lock.json`: `patch` version increment (backward-compatible fix of the shipped application).
- No change to data, state, Google APIs, or the Statistics page.
