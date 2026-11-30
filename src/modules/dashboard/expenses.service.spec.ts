import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { AppActions, spreadsheetIdSelector } from 'src/@state';
import { FAILURE_MESSAGES } from 'src/@state/report-failure';
import { NetworkStatusService, OutboxService, SpreadsheetService } from 'src/services';
import { Expense, OutboxRecord, Sheet } from 'src/shared/models';

import { ExpensesService } from './expenses.service';

function makeExpense(comment: string): Expense {
  return { category: 'Food', comment, amount: 12.5, date: new Date(2024, 0, 16, 12, 14, 23), isInDebt: false };
}

function makeRecord(expense: Expense): OutboxRecord {
  return {
    localId: 'r-1',
    kind: 'addExpense',
    spreadsheetId: 'spsh-1',
    payload: { sheetId: 3, expense },
    enqueuedAt: 1000,
    status: 'pending',
    attempts: 0,
  };
}

describe('ExpensesService', () => {
  let outbox: { add: ReturnType<typeof vi.fn>; confirmed$: Subject<OutboxRecord>; sent$: Subject<OutboxRecord> };
  let dispatch: ReturnType<typeof vi.fn>;
  let online$: BehaviorSubject<boolean>;
  let workbook$: BehaviorSubject<string | undefined>;
  let router: { url: string };
  let spreadsheet: {
    getSpreadsheetId: ReturnType<typeof vi.fn>;
    loadExpenses: ReturnType<typeof vi.fn>;
    loadLastExpenses: ReturnType<typeof vi.fn>;
    deleteSheetRow: ReturnType<typeof vi.fn>;
  };
  let service: ExpensesService;

  const sheet: Sheet = { id: 99, title: 'Sheet1' };

  beforeEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-empty-function -- `log` is a global installed by main.ts; tests only need it to exist
    (globalThis as unknown as { log: (...args: unknown[]) => void }).log = () => {};
    outbox = { add: vi.fn(), confirmed$: new Subject<OutboxRecord>(), sent$: new Subject<OutboxRecord>() };
    dispatch = vi.fn();
    online$ = new BehaviorSubject(true);
    workbook$ = new BehaviorSubject<string | undefined>('spsh-1');
    router = { url: '/dashboard' };
    spreadsheet = {
      getSpreadsheetId: vi.fn().mockReturnValue('spsh-1'),
      loadExpenses: vi.fn().mockReturnValue(of([])),
      loadLastExpenses: vi.fn(),
      deleteSheetRow: vi.fn().mockReturnValue(of({})),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: OutboxService, useValue: outbox },
        { provide: Store, useValue: { dispatch, select: (selector: unknown) => (selector === spreadsheetIdSelector ? workbook$ : of()) } },
        { provide: NetworkStatusService, useValue: { online$ } },
        { provide: SpreadsheetService, useValue: spreadsheet },
        { provide: Router, useValue: router },
      ],
    });

    service = TestBed.inject(ExpensesService);
  });

  afterEach(() => {
    delete (globalThis as unknown as { log?: unknown }).log;
  });

  describe('add', () => {
    it('should_hand_the_expense_to_the_outbox_and_not_call_the_spreadsheet', () => {
      const expense = makeExpense('lunch');

      service.add(3, expense);

      expect(outbox.add).toHaveBeenCalledWith(3, expense);
      expect(spreadsheet.loadExpenses).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  describe('load', () => {
    it('uses today when only from is supplied', () => {
      const today = new Date();
      service.load({ sheetId: 1, from: new Date(2024, 0, 16) });

      expect(spreadsheet.loadExpenses).toHaveBeenCalledWith({
        sheetId: 1,
        from: new Date(today.getFullYear(), today.getMonth(), 1),
        to: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1),
      });
    });

    it('loads only through the selected day in the current month', () => {
      const today = new Date();
      const selected = new Date(today.getFullYear(), today.getMonth(), 1, 12);
      service.load({ sheetId: 1, to: selected });

      expect(spreadsheet.loadExpenses).toHaveBeenCalledWith({
        sheetId: 1,
        from: new Date(today.getFullYear(), today.getMonth(), 1),
        to: new Date(today.getFullYear(), today.getMonth(), 2),
      });
      expect(selected.getHours()).toBe(12);
    });

    it('loads a past month through the selected day, including leap day', () => {
      service.load({ sheetId: 1, to: new Date(2024, 1, 29, 15, 30) });

      expect(spreadsheet.loadExpenses).toHaveBeenCalledWith({
        sheetId: 1,
        from: new Date(2024, 1, 1),
        to: new Date(2024, 2, 1),
      });
    });

    it('preserves the explicit statistics range', () => {
      const request = { sheetId: 1, from: new Date(2024, 0, 1), to: new Date(2024, 1, 1) };
      service.load(request);

      expect(spreadsheet.loadExpenses).toHaveBeenCalledWith(request);
    });

    it('should_store_the_loaded_expenses_and_toggle_loading', () => {
      const loaded = [makeExpense('a')];
      spreadsheet.loadExpenses.mockReturnValue(of(loaded));

      service.load({ sheetId: 1 });

      const today = new Date();
      expect(spreadsheet.loadExpenses).toHaveBeenCalledWith({
        sheetId: 1,
        from: new Date(today.getFullYear(), today.getMonth(), 1),
        to: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1),
      });
      expect(service.expenses()).toEqual(loaded);
      expect(dispatch).toHaveBeenCalledWith(AppActions.loading({ loading: true }));
      expect(dispatch).toHaveBeenLastCalledWith(AppActions.loading({ loading: false }));
    });

    it('should_wait_until_online_and_then_load', () => {
      online$.next(false);
      const response = new Subject<Expense[]>();
      spreadsheet.loadExpenses.mockReturnValue(response);

      service.load({ sheetId: 1 });
      expect(spreadsheet.loadExpenses).not.toHaveBeenCalled();
      expect(service.isLoading()).toBe(false);

      online$.next(true);
      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(1);
      expect(service.isLoading()).toBe(true);
      response.next([]);
      response.complete();
      expect(service.isLoading()).toBe(false);
    });

    it('reports the current load failure once, clears saved rows, and recovers on success', () => {
      spreadsheet.loadExpenses.mockReturnValue(of([makeExpense('a')]));
      service.load({ sheetId: 1 });
      spreadsheet.loadExpenses.mockReturnValue(throwError(() => new Error('boom')));
      dispatch.mockClear();

      service.load({ sheetId: 1 });

      expect(service.expenses()).toEqual([]);
      expect(service.isLoading()).toBe(false);
      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        AppActions.loading({ loading: true }),
        AppActions.loading({ loading: false }),
        AppActions.operationFailed({ source: 'loadExpenses$', message: FAILURE_MESSAGES.loadExpenses$ }),
      ]);
      spreadsheet.loadExpenses.mockReturnValue(of([makeExpense('b')]));
      service.load({ sheetId: 1 });
      expect(service.expenses()).toEqual([makeExpense('b')]);
    });

    it.each(['person', 'day'] as const)('clears rows and detaches the old read when the %s changes', change => {
      const selected = { sheetId: 3, to: new Date(2024, 0, 16) };
      const stale = new Subject<Expense[]>();
      const current = new Subject<Expense[]>();
      spreadsheet.loadExpenses
        .mockReturnValueOnce(of([makeExpense('old')]))
        .mockReturnValueOnce(stale)
        .mockReturnValueOnce(current);
      service.load(selected);
      service.load({ ...selected, to: new Date(selected.to) });
      expect(service.expenses()).toEqual([makeExpense('old')]);

      service.load(change === 'person' ? { ...selected, sheetId: 4 } : { ...selected, to: new Date(2024, 0, 17) });
      expect(service.expenses()).toEqual([]);
      expect(stale.observed).toBe(false);
      expect(current.observed).toBe(true);
      stale.next([makeExpense('obsolete')]);
      expect(service.expenses()).toEqual([]);
      current.next([makeExpense('new')]);
      current.complete();
      expect(service.expenses()).toEqual([makeExpense('new')]);
    });

    it('invalidates an unmounted Dashboard read on a workbook switch and reconnects only for the new selection', () => {
      const old = new Subject<Expense[]>();
      spreadsheet.loadExpenses.mockReturnValue(old);
      service.load({ sheetId: 3, to: new Date(2024, 0, 16) });
      old.next([makeExpense('old workbook')]);
      router.url = '/setup';
      online$.next(false);
      workbook$.next('spsh-2');
      spreadsheet.getSpreadsheetId.mockReturnValue('spsh-2');
      expect(old.observed).toBe(false);
      expect(service.expenses()).toEqual([]);
      old.next([makeExpense('obsolete')]);
      outbox.confirmed$.next(makeRecord(makeExpense('old workbook send')));
      outbox.sent$.next(makeRecord(makeExpense('old workbook send')));
      expect(service.expenses()).toEqual([]);
      router.url = '/dashboard';
      service.load({ sheetId: 3, to: new Date(2024, 1, 1) });
      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(1);

      spreadsheet.loadExpenses.mockReturnValue(of([makeExpense('new workbook')]));
      online$.next(true);
      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(2);
      expect(spreadsheet.loadExpenses).toHaveBeenLastCalledWith({ sheetId: 3, from: new Date(2024, 1, 1), to: new Date(2024, 1, 2) });
      expect(service.expenses()).toEqual([makeExpense('new workbook')]);
    });

    it('cancels a read and a later offline wait when the selection is cleared', () => {
      const response = new Subject<Expense[]>();
      spreadsheet.loadExpenses.mockReturnValue(response);
      service.load({ sheetId: 3 });
      expect(response.observed).toBe(true);
      service.clearSelection();
      expect(response.observed).toBe(false);
      expect(service.isLoading()).toBe(false);

      online$.next(false);
      service.load({ sheetId: 3 });
      service.clearSelection();
      online$.next(true);
      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(1);
    });
  });

  // deleteSheetRow gets the index of the target in a fresh read of the last 100 rows, not its
  // position in the (possibly stale) list used only for the optimistic removal.
  describe('delete', () => {
    function seed(expenses: Array<Expense>): void {
      spreadsheet.loadExpenses.mockReturnValue(of(expenses));
      service.load({ sheetId: sheet.id });
    }

    it('should_pass_the_index_found_in_the_reloaded_100_row_window_to_deleteSheetRow_not_the_list_index', () => {
      const target = makeExpense('lunch');
      const old = [makeExpense('a'), target, makeExpense('b')];
      seed(old);
      const reloaded = ['x0', 'x1', 'x2', 'x3', 'x4', 'lunch', 'x6'].map(makeExpense);
      spreadsheet.loadLastExpenses.mockReturnValue(of(reloaded));

      service.delete(sheet, target);

      expect(spreadsheet.loadLastExpenses).toHaveBeenCalledWith(sheet.title, 100);
      expect(spreadsheet.deleteSheetRow).toHaveBeenCalledWith(sheet.id, 5);
      expect(service.expenses()).toEqual([old[0], old[2]]);
      expect(dispatch).toHaveBeenLastCalledWith(AppActions.loading({ loading: false }));
    });

    it('should_restore_the_row_and_report_failure_when_the_expense_is_not_in_the_last_100_rows', () => {
      const target = makeExpense('lunch');
      const old = [makeExpense('a'), target, makeExpense('b')];
      seed(old);
      spreadsheet.loadLastExpenses.mockReturnValue(of([makeExpense('x0'), makeExpense('x1')]));

      service.delete(sheet, target);

      expect(spreadsheet.deleteSheetRow).not.toHaveBeenCalled();
      expect(service.expenses()).toEqual(old);
      expect(dispatch).toHaveBeenCalledWith(
        AppActions.operationFailed({ source: 'deleteExpense$', message: FAILURE_MESSAGES.deleteExpense$ }),
      );
    });

    it('should_clamp_the_restore_position_when_the_list_has_shrunk_below_the_backup_index', () => {
      const target = makeExpense('lunch');
      seed([makeExpense('a'), makeExpense('b'), makeExpense('c'), target]); // backup index 3
      const lastRows$ = new Subject<Array<Expense>>();
      spreadsheet.loadLastExpenses.mockReturnValue(lastRows$);

      service.delete(sheet, target);
      seed([makeExpense('only')]); // the list shrinks while the delete is in flight
      lastRows$.next([makeExpense('x0')]); // target absent -> restore

      expect(service.expenses()).toEqual([makeExpense('only'), target]);
    });
  });

  describe('reload after the outbox sends', () => {
    const lastSent = makeRecord(makeExpense('lunch'));

    it('reloads the active normalized range even if the last sent row belongs elsewhere', () => {
      service.load({ sheetId: 4, to: new Date(2024, 1, 29, 12) });
      const request = { sheetId: 4, from: new Date(2024, 1, 1), to: new Date(2024, 2, 1) };
      outbox.confirmed$.next(lastSent);
      expect(service.expenses()).toEqual([]);
      outbox.sent$.next(lastSent);

      expect(spreadsheet.loadExpenses.mock.calls).toEqual([[request], [request]]);
    });

    it('should_not_reload_on_a_dashboard_sub_route', () => {
      service.load({ sheetId: 3, to: lastSent.payload.expense.date });
      router.url = '/dashboard/statistics';

      outbox.sent$.next(lastSent);

      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(1);
    });

    it('skips the pass refresh without an active selection', () => {
      outbox.sent$.next(lastSent);
      expect(spreadsheet.loadExpenses).not.toHaveBeenCalled();
    });

    it.each([
      { outcome: 'success', timing: 'before the pass ends', afterPass: false },
      { outcome: 'error', timing: 'before the pass ends', afterPass: false },
      { outcome: 'success', timing: 'during the replacement read', afterPass: true },
      { outcome: 'error', timing: 'during the replacement read', afterPass: true },
    ])('ignores a stale $outcome $timing', ({ outcome, afterPass }) => {
      const [a, b, c] = ['a', 'b', 'c'].map(makeExpense);
      const record = makeRecord(c);
      const stale = new Subject<Expense[]>();
      const replacement = new Subject<Expense[]>();
      const selection = { sheetId: 3, to: c.date };
      spreadsheet.loadExpenses
        .mockReturnValueOnce(of([a, b]))
        .mockReturnValueOnce(stale)
        .mockReturnValueOnce(replacement);
      service.load(selection);
      service.load(selection);

      outbox.confirmed$.next(record);
      expect(stale.observed).toBe(false);
      expect(service.expenses()).toEqual([c, a, b]);
      expect(service.isLoading()).toBe(false);
      expect(dispatch).toHaveBeenLastCalledWith(AppActions.loading({ loading: false }));

      if (afterPass) outbox.sent$.next(record);
      if (outcome === 'success') {
        stale.next([a]);
        stale.complete();
      } else {
        stale.error(new Error('stale'));
      }
      expect(service.expenses()).toEqual([c, a, b]);
      expect(service.isLoading()).toBe(afterPass);
      expect(dispatch).toHaveBeenLastCalledWith(AppActions.loading({ loading: afterPass }));
      expect(dispatch.mock.calls.map(([action]) => action.type)).not.toContain(AppActions.operationFailed.type);

      if (!afterPass) outbox.sent$.next(record);
      expect(spreadsheet.loadExpenses).toHaveBeenCalledTimes(3);
      expect(replacement.observed).toBe(true);
      expect(service.isLoading()).toBe(true);
      replacement.next([b, c]);
      replacement.complete();
      expect(service.expenses()).toEqual([b, c]);
      expect(service.isLoading()).toBe(false);
      expect(dispatch).toHaveBeenLastCalledWith(AppActions.loading({ loading: false }));
    });
  });
});
