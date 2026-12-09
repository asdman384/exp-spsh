# Tasks

## 1. Fixed layout in the shared table

- [x] 1.1 Add the `fixedLayout = input(false)` signal to `ExpensesTableComponent` and bind `[class.fixed-layout]="fixedLayout()"` on the `<table>` in `expenses-table.component.html`; verify with a new spec test that the class is absent by default and present when the input is `true`.
- [x] 1.2 Add the `.fixed-layout` rules to `expenses-table.component.scss`: `table-layout: fixed`; Category width `var(--exp-table-category-column-width, 128px)`; Amount width `var(--exp-table-amount-column-width, 96px)`; Debt width `var(--exp-table-debt-column-width, 64px)`; no width on Comment; `overflow-wrap: anywhere` on category and comment cells. Verify with a new spec test in headless Chromium: with `fixedLayout` true, the Category header width is the same before and after a row with a long category name (no spaces), a long comment, and a large amount is added to `dataSource`.
- [x] 1.3 Add a spec test that the Category header width does not change when a row with `isInDebt: true` makes the Debt column appear; verify it passes with `npx ng test --watch=false --include src/shared/components/expenses-table/expenses-table.component.spec.ts`.
- [x] 1.4 Update `knowledge/interfaces/expenses-table-component.md` (Inputs table and Rendering section, as present-tense statements) and add an entry to `knowledge/log.md`; verify the concept lists `fixedLayout` and the three custom properties.

## 2. Dashboard uses the fixed layout

- [x] 2.1 Pass `[fixedLayout]="true"` to `<expenses-table>` in `src/modules/dashboard/dashboard/dashboard-page.container.html`; verify with a test in `dashboard-page.container.spec.ts` that the dashboard table has the `fixed-layout` class and that the Statistics tables do not (existing `statistics.container.spec.ts` tests still pass).
- [x] 2.2 Increment the version with `npm --no-git-tag-version version patch`; verify `package.json` and both version fields in `package-lock.json` show the same new version.

## 3. Integration checks

- [x] 3.1 Run `node scripts/harness.mjs --lint --typecheck --test`; verify lint, type check, and all tests pass.
- [x] 3.2 Visual check at 425 × 896 (`npm run watch` + `npm run serve`, open `http://localhost:4200/exp-spsh/`): add expenses with a long category, a long comment, a large amount, and a debt; verify the Category column boundary does not move, long text wraps inside its column, the table does not scroll horizontally, and swipe-to-delete still works. Tune the custom property values on the dashboard host if the start values do not fit.

## Workflow follow-up

- Archive the change after review.
