import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { EMPTY, Subject, catchError, exhaustMap, filter, finalize, switchMap, takeUntil, tap } from 'rxjs';

import { AppActions, spreadsheetIdSelector } from 'src/@state';
import { FAILURE_MESSAGES, reportFailure } from 'src/@state/report-failure';
import { ROUTE } from 'src/constants';
import { NetworkStatusService, OutboxService, SpreadsheetService } from 'src/services';
import { isExpenseEqual } from 'src/shared/helpers';
import { Expense, Sheet } from 'src/shared/models';

export interface ExpensesFilter {
  sheetId: number;
  from?: Date;
  to?: Date;
}

interface DashboardSelection extends Required<ExpensesFilter> {
  spreadsheetId: string;
}

/**
 * Owns the saved expenses for the selected Dashboard workbook, person, and date range.
 * Adds each confirmed expense to the list and reloads the selection after the send pass.
 */
@Injectable({ providedIn: 'root' })
export class ExpensesService {
  private readonly store = inject(Store);
  private readonly spreadsheet = inject(SpreadsheetService);
  private readonly status = inject(NetworkStatusService);
  private readonly router = inject(Router);
  private readonly outbox = inject(OutboxService);

  private readonly state = signal<Array<Expense>>([]);
  readonly expenses = this.state.asReadonly();
  private readonly loading = signal(false);
  readonly isLoading = this.loading.asReadonly();

  private spreadsheetId: string | undefined;
  private activeSelection: DashboardSelection | undefined;
  private readonly load$ = new Subject<DashboardSelection | undefined>();
  private readonly delete$ = new Subject<{ sheet: Sheet; expense: Expense }>();
  private readonly matchingConfirmations$ = this.outbox.confirmed$.pipe(
    filter(({ spreadsheetId, payload: { sheetId, expense } }) => {
      const selection = this.activeSelection;
      const date = expense.date;
      return (
        !!date &&
        selection?.spreadsheetId === spreadsheetId &&
        selection.sheetId === sheetId &&
        date >= selection.from &&
        date < selection.to
      );
    }),
  );

  constructor() {
    this.load$
      .pipe(
        switchMap(selection =>
          selection
            ? this.status.online$.pipe(
                filter(Boolean),
                switchMap(() => this.readExpenses(selection)),
              )
            : EMPTY,
        ),
      )
      .subscribe();

    this.delete$.pipe(exhaustMap(({ sheet, expense }) => this.deleteRemote(sheet, expense))).subscribe();

    this.store.select(spreadsheetIdSelector).subscribe(spreadsheetId => {
      if (spreadsheetId === this.spreadsheetId) return;
      this.spreadsheetId = spreadsheetId;
      this.clearSelection();
    });

    this.matchingConfirmations$.subscribe(({ payload: { expense } }) => this.state.update(expenses => [expense, ...expenses]));

    this.outbox.sent$.pipe(filter(() => this.isOnDashboard())).subscribe(() => {
      if (this.activeSelection) this.load$.next(this.activeSelection);
    });
  }

  load(request: ExpensesFilter): void {
    log('ExpensesService::load', request);
    if (!this.spreadsheetId) {
      this.clearSelection();
      return;
    }

    const { sheetId, from, to } = request;
    const range = from && to ? { sheetId, from: new Date(from), to: new Date(to) } : monthThroughDay(sheetId, to ?? new Date());
    const selection = this.activeSelection;
    if (
      selection?.spreadsheetId !== this.spreadsheetId ||
      selection.sheetId !== sheetId ||
      selection.from.getTime() !== range.from.getTime() ||
      selection.to.getTime() !== range.to.getTime()
    ) {
      this.activeSelection = { spreadsheetId: this.spreadsheetId, ...range };
      this.state.set([]);
    }
    this.load$.next(this.activeSelection);
  }

  clearSelection(): void {
    this.activeSelection = undefined;
    this.state.set([]);
    this.load$.next(undefined);
  }

  /** Queues the expense in the outbox; the outbox sends it when the spreadsheet is reachable. */
  add(sheetId: number, expense: Expense): void {
    this.outbox.add(sheetId, expense);
  }

  /** Removes the row from the list at once and puts it back if the spreadsheet delete fails. */
  delete(sheet: Sheet, expense: Expense): void {
    log('ExpensesService::delete', sheet, expense);
    this.delete$.next({ sheet, expense });
  }

  private readExpenses({ spreadsheetId, sheetId, from, to }: DashboardSelection) {
    if (spreadsheetId !== this.spreadsheetId || spreadsheetId !== this.spreadsheet.getSpreadsheetId()) return EMPTY;

    this.loading.set(true);
    this.store.dispatch(AppActions.loading({ loading: true }));
    let failed = false;
    return this.spreadsheet.loadExpenses({ sheetId, from, to }).pipe(
      takeUntil(this.matchingConfirmations$),
      tap(expenses => this.state.set(expenses)),
      catchError(error => {
        failed = true;
        this.state.set([]);
        return reportFailure('loadExpenses$', this.store)(error);
      }),
      finalize(() => {
        this.loading.set(false);
        if (!failed) this.store.dispatch(AppActions.loading({ loading: false }));
      }),
    );
  }

  private deleteRemote(sheet: Sheet, expense: Expense) {
    const selection = this.activeSelection;
    const index = this.state().findIndex(e => isExpenseEqual(e, expense));
    const backup = ~index ? { expense: this.state()[index], index } : null;
    if (backup) {
      this.state.update(expenses => expenses.filter((_, i) => i !== index));
    }

    this.store.dispatch(AppActions.loading({ loading: true }));
    return this.spreadsheet.loadLastExpenses(sheet.title, 100).pipe(
      switchMap(expenses => {
        const i = expenses.findIndex(e => isExpenseEqual(e, expense));
        if (!~i) {
          throw `cannot find expense in the last 100 rows`;
        }
        return this.spreadsheet.deleteSheetRow(sheet.id, i);
      }),
      tap(() => this.store.dispatch(AppActions.loading({ loading: false }))),
      catchError(e => {
        log(e);
        if (backup && this.activeSelection === selection && !this.state().some(x => isExpenseEqual(x, backup.expense))) {
          this.state.update(expenses => {
            const restored = [...expenses];
            restored.splice(Math.min(backup.index, restored.length), 0, backup.expense);
            return restored;
          });
        }
        this.store.dispatch(AppActions.loading({ loading: false }));
        this.store.dispatch(AppActions.operationFailed({ source: 'deleteExpense$', message: FAILURE_MESSAGES.deleteExpense$ }));
        return EMPTY;
      }),
    );
  }

  private isOnDashboard(): boolean {
    const [path] = this.router.url.split('?');
    return path.split(';')[0] === `/${ROUTE.dashboard}`;
  }
}

/** Includes the first day of the month through the selected local calendar day. */
function monthThroughDay(sheetId: number, date: Date): Required<ExpensesFilter> {
  const from = new Date(date.getFullYear(), date.getMonth(), 1);
  const to = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return { sheetId, from, to };
}
