import { CdkDrag, CdkDragEnd } from '@angular/cdk/drag-drop';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatCheckbox } from '@angular/material/checkbox';
import { By } from '@angular/platform-browser';
import { Expense } from 'src/shared/models';

import { ExpensesTableComponent } from './expenses-table.component';

// `fakeAsync`/`tick` require zone.js's ProxyZone, which is wired up via the Jasmine test-runner
// shim in `zone.js/testing`. This project's Angular Vitest runner does not go through Jasmine,
// so `fakeAsync` throws "Expected to be running in 'ProxyZone', but it was not found." here.
// A plain macrotask flush (a zero-delay `setTimeout`) is used instead to wait out
// `EventEmitter`'s async (`isAsync: true`) delivery, which itself is implemented with a real
// `setTimeout(fn)` (see `@angular/core`'s `EventEmitter_.wrapInTimeout`).
function flushMacrotasks(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve));
}

function fullRow(overrides: Partial<Expense> = {}): Expense {
  return {
    date: new Date('2024-01-01'),
    amount: 10,
    category: 'Food',
    comment: 'lunch',
    isInDebt: false,
    ...overrides,
  };
}

function aggregateRow(overrides: Partial<Expense> = {}): Expense {
  return {
    category: 'Food',
    amount: 42,
    ...overrides,
  };
}

/** Column keys currently rendered as `<th>` cells, in DOM order, derived from the
 * `mat-column-<name>` class Angular Material's CDK table applies to every header cell. */
function renderedHeaderColumns(fixture: ComponentFixture<ExpensesTableComponent>): string[] {
  return fixture.debugElement
    .queryAll(By.css('th'))
    .map(de => Array.from(de.nativeElement.classList as DOMTokenList).find((c: string) => c.startsWith('mat-column-')))
    .filter((c): c is string => !!c)
    .map(c => c.replace('mat-column-', ''));
}

function isDragDisabledOnFirstRow(fixture: ComponentFixture<ExpensesTableComponent>): boolean {
  const rowDe = fixture.debugElement.query(By.css('tr[mat-row]'));
  return (rowDe.nativeElement as HTMLElement).classList.contains('cdk-drag-disabled');
}

function bodyRowCheckboxes(fixture: ComponentFixture<ExpensesTableComponent>): MatCheckbox[] {
  return fixture.debugElement.queryAll(By.css('td.mat-column-select mat-checkbox')).map(de => de.componentInstance as MatCheckbox);
}

describe('ExpensesTableComponent', () => {
  let component: ExpensesTableComponent;
  let fixture: ComponentFixture<ExpensesTableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ExpensesTableComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ExpensesTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows accessible queued icons with hidden dates and preserves metadata on swipe', () => {
    const queued = { ...fullRow(), enqueuedAt: 0 };
    fixture.componentRef.setInput('showDateCol', false);
    fixture.componentRef.setInput('draggable', true);
    fixture.componentRef.setInput('dataSource', [queued, { ...fullRow(), enqueuedAt: 123 }, fullRow(), aggregateRow()]);
    fixture.detectChanges();
    const rows = fixture.debugElement.queryAll(By.css('tr[mat-row]'));
    expect(rows.map(row => row.nativeElement.classList.contains('queued-row'))).toEqual([true, true, false, false]);
    const icons = fixture.nativeElement.querySelectorAll('.queued-icon');
    expect(icons).toHaveLength(2);
    for (const icon of icons) {
      expect(icon.getAttribute('role')).toBe('img');
      expect(icon.getAttribute('aria-label')).toBe('Not sent yet');
      expect(icon.getAttribute('aria-hidden')).toBe('false');
    }
    expect(renderedHeaderColumns(fixture)).not.toContain('date');
    const deleted = vi.fn();
    component.deleteRow.subscribe(deleted);
    rows[0].triggerEventHandler('cdkDragEnded', {
      distance: { x: 150, y: 0 },
      source: { data: queued, setFreeDragPosition: vi.fn(), reset: vi.fn() },
    });
    expect(deleted).toHaveBeenCalledExactlyOnceWith(queued);
  });

  describe('queued to saved transition', () => {
    const bodyRows = () => fixture.debugElement.queryAll(By.css('tr[mat-row]')).map(row => row.nativeElement as HTMLElement);

    it('keeps one row element when a queued row is saved and read again', () => {
      const other = fullRow({ category: 'Rent', date: new Date('2024-01-01T08:00:00') });
      const expense = fullRow({ comment: '', date: new Date('2024-01-01T10:00:00.250') });
      fixture.componentRef.setInput('dataSource', [{ ...expense, enqueuedAt: 1 }, other]);
      fixture.detectChanges();
      const [queuedRow, otherRow] = bodyRows();
      expect(queuedRow.classList).toContain('queued-row');

      fixture.componentRef.setInput('dataSource', [expense, other]);
      fixture.detectChanges();
      expect(bodyRows()).toEqual([queuedRow, otherRow]);
      expect(queuedRow.classList).not.toContain('queued-row');

      // The sheet read returns new objects without milliseconds or an empty comment.
      const reloaded = fullRow({ comment: undefined, date: new Date('2024-01-01T10:00:00') });
      fixture.componentRef.setInput('dataSource', [reloaded, { ...other }]);
      fixture.detectChanges();
      expect(bodyRows()).toEqual([queuedRow, otherRow]);
      expect(fixture.debugElement.query(By.css('tr[mat-row]')).injector.get(CdkDrag).data).toBe(reloaded);
    });

    it('hides the status icon of a saved row from assistive technology', () => {
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      const icon = fixture.nativeElement.querySelector('.status-icon') as HTMLElement;
      expect(icon.classList).not.toContain('queued-icon');
      expect(icon.getAttribute('aria-hidden')).toBe('true');
      expect(icon.hasAttribute('role')).toBe(false);
      expect(icon.hasAttribute('aria-label')).toBe(false);
      expect(getComputedStyle(icon).opacity).toBe('0');
    });
  });

  // [AC7 / showDateCol input]
  describe('showDateCol input', () => {
    it('should_render_date_column_when_showDateCol_is_true', () => {
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).toContain('date');
    });

    it('should_hide_date_column_when_showDateCol_is_false', () => {
      // Flags must be set before `dataSource` so the current implementation's
      // dataSource-gated `defineCols()` reads the updated value in the same recompute.
      fixture.componentRef.setInput('showDateCol', false);
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).not.toContain('date');
    });
  });

  // [AC7 / dataSource input]
  describe('dataSource input', () => {
    it('should_render_only_columns_with_data_for_aggregate_rows', () => {
      fixture.componentRef.setInput('dataSource', [aggregateRow()]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).toEqual(['category', 'amount']);
    });

    it('should_render_all_default_columns_for_full_rows', () => {
      fixture.componentRef.setInput('dataSource', [fullRow({ isInDebt: true })]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).toEqual(['date', 'category', 'amount', 'comment', 'isInDebt']);
    });

    it('should_hide_comment_column_when_every_comment_is_empty', () => {
      fixture.componentRef.setInput('dataSource', [fullRow({ comment: '' }), fullRow({ comment: '  ' })]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).toEqual(['date', 'category', 'amount']);
    });

    it('should_render_one_body_row_per_dataSource_entry_with_matching_cell_content', () => {
      const rows = [fullRow({ category: 'Rent' }), fullRow({ category: 'Groceries' })];
      fixture.componentRef.setInput('dataSource', rows);
      fixture.detectChanges();

      const rowEls = fixture.debugElement.queryAll(By.css('tr[mat-row]'));
      expect(rowEls.length).toBe(2);

      const categoryCells = fixture.debugElement.queryAll(By.css('td.mat-column-category'));
      expect(categoryCells.map(de => (de.nativeElement as HTMLElement).textContent?.trim())).toEqual(['Rent', 'Groceries']);
    });

    it('should_render_no_body_rows_when_dataSource_is_empty', () => {
      expect(fixture.debugElement.queryAll(By.css('tr[mat-row]')).length).toBe(0);
    });

    it('keeps the Category and Amount header when dataSource becomes empty', () => {
      fixture.componentRef.setInput('dataSource', [fullRow({ isInDebt: true })]);
      fixture.detectChanges();
      fixture.componentRef.setInput('dataSource', []);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).toEqual(['category', 'amount']);
    });
  });

  describe('month summary', () => {
    const rows = [
      { category: 'Food', amount: 460.1, share: 13.29, delta: -566.1, previousOnly: false },
      { category: 'TOTAL', amount: 267, share: 7.7, delta: 267, previousOnly: false },
      { category: 'Health', amount: 0, share: 0, delta: -56, previousOnly: true },
      { category: 'Zero', amount: 0, share: 0, delta: -0.001, previousOnly: false },
    ];
    let table: HTMLTableElement;

    function checkbox(name: string): HTMLInputElement {
      return table.querySelector<HTMLInputElement>(`input[aria-label="Select ${name}"]`)!;
    }

    beforeEach(() => {
      fixture.componentRef.setInput('summaryMonthLabel', 'Oct');
      fixture.componentRef.setInput('dataSource', rows);
      fixture.detectChanges();
      table = fixture.nativeElement.querySelector('table.category-summary');
    });

    it('renders separate amount, share and change cells and mutes only previous-month categories', () => {
      expect(renderedHeaderColumns(fixture)).toEqual(['category', 'amount', 'share', 'delta']);
      expect(Array.from(table.querySelectorAll('th'), cell => cell.textContent.trim())).toEqual(['Category', 'Amount', 'Share', 'vs Oct']);
      const bodyRows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr[data-category]'));
      expect(bodyRows.map(row => Array.from(row.cells, cell => cell.textContent.trim()))).toEqual([
        ['Food', '460,1', '13,3%', '−566,1'],
        ['TOTAL', '267', '7,7%', '+267'],
        ['Health', '0', '0%', '−56'],
        ['Zero', '0', '0%', '0'],
      ]);
      expect(bodyRows.filter(row => row.classList.contains('previous-only')).map(row => row.dataset['category'])).toEqual(['Health']);
    });

    it('emits synchronous user intents for a category named TOTAL and the header', () => {
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('selected', rows);
      fixture.detectChanges();
      expect(renderedHeaderColumns(fixture)).toEqual(['select', 'category', 'amount', 'share', 'delta']);
      const toggle = vi.fn();
      component.summarySelectionToggle.subscribe(toggle);
      expect(checkbox('TOTAL').checked).toBe(true);
      checkbox('TOTAL').click();
      expect(toggle.mock.calls).toEqual([['TOTAL']]);
      checkbox('all categories').click();
      expect(toggle.mock.calls).toEqual([['TOTAL'], [null]]);
    });

    it('updates checkboxes for fresh rows and tracks the same category element without emitting a user intent', () => {
      const toggle = vi.fn();
      component.summarySelectionToggle.subscribe(toggle);
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('selected', rows);
      fixture.detectChanges();
      const header = checkbox('all categories');
      expect(header.checked).toBe(true);
      expect(header.indeterminate).toBe(false);
      const food = checkbox('Food');
      const refreshed = rows.map(row => ({ ...row })).reverse();
      fixture.componentRef.setInput('dataSource', refreshed);
      fixture.componentRef.setInput(
        'selected',
        refreshed.filter(row => row.category !== 'Food'),
      );
      fixture.detectChanges();
      expect(checkbox('Food')).toBe(food);
      expect(food.checked).toBe(false);
      expect(checkbox('TOTAL').checked).toBe(true);
      expect(header.checked).toBe(false);
      expect(header.indeterminate).toBe(true);
      fixture.componentRef.setInput('selected', []);
      fixture.detectChanges();
      expect(header.checked).toBe(false);
      expect(header.indeterminate).toBe(false);
      expect(header.disabled).toBe(false);
      fixture.componentRef.setInput('dataSource', []);
      fixture.detectChanges();
      expect(header.disabled).toBe(true);
      expect(toggle).not.toHaveBeenCalled();
    });
  });

  describe('fixedLayout input', () => {
    function table(): HTMLTableElement {
      return fixture.nativeElement.querySelector('table');
    }

    function headerWidth(column: string): number {
      return fixture.nativeElement.querySelector(`th.mat-column-${column}`).getBoundingClientRect().width;
    }

    function setUpFixedTable(rows: Expense[]): void {
      (fixture.nativeElement as HTMLElement).style.width = '425px';
      fixture.componentRef.setInput('fixedLayout', true);
      fixture.componentRef.setInput('showDateCol', false);
      fixture.componentRef.setInput('dataSource', rows);
      fixture.detectChanges();
    }

    it('does not set the fixed-layout class by default', () => {
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(table().classList).not.toContain('fixed-layout');
    });

    it('sets the fixed-layout class when fixedLayout is true', () => {
      fixture.componentRef.setInput('fixedLayout', true);
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(table().classList).toContain('fixed-layout');
      expect(getComputedStyle(table()).tableLayout).toBe('fixed');
    });

    it('keeps the Category and Comment widths when a row with long text and a large amount is added', () => {
      const rows = [fullRow({ category: 'Food', comment: 'lunch' })];
      setUpFixedTable(rows);
      const categoryBefore = headerWidth('category');
      const commentBefore = headerWidth('comment');
      const tableBefore = table().getBoundingClientRect().width;

      setUpFixedTable([
        ...rows,
        fullRow({
          category: 'Supercalifragilisticexpialidociouscategoryname',
          comment: 'A very long comment that is much longer than every other comment in the table',
          amount: 1234567.89,
        }),
      ]);

      expect(headerWidth('category')).toBe(categoryBefore);
      expect(headerWidth('comment')).toBe(commentBefore);
      expect(table().getBoundingClientRect().width).toBe(tableBefore);
    });

    it('keeps the Category width when the Debt column appears', () => {
      const rows = [fullRow({ isInDebt: false })];
      setUpFixedTable(rows);
      expect(renderedHeaderColumns(fixture)).not.toContain('isInDebt');
      const categoryBefore = headerWidth('category');

      setUpFixedTable([...rows, fullRow({ isInDebt: true })]);

      expect(renderedHeaderColumns(fixture)).toContain('isInDebt');
      expect(headerWidth('category')).toBe(categoryBefore);
    });
  });

  // [AC7 / draggable input]
  describe('draggable input', () => {
    it('should_disable_drag_by_default', () => {
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(isDragDisabledOnFirstRow(fixture)).toBe(true);
    });

    it('should_enable_drag_when_draggable_is_true', () => {
      fixture.componentRef.setInput('draggable', true);
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(isDragDisabledOnFirstRow(fixture)).toBe(false);
    });
  });

  // [AC7 / selectable input]
  describe('selectable input', () => {
    it('should_hide_select_column_by_default', () => {
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)).not.toContain('select');
    });

    it('should_show_select_column_when_selectable_is_true', () => {
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();

      expect(renderedHeaderColumns(fixture)[0]).toBe('select');
    });
  });

  // [AC7 / selected input]
  describe('selected input', () => {
    it('should_mark_provided_rows_as_selected_in_rendered_checkboxes', () => {
      const rows = [fullRow({ category: 'Rent' }), fullRow({ category: 'Groceries' })];
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('dataSource', rows);
      fixture.componentRef.setInput('selected', [rows[0]]);
      fixture.detectChanges();

      const checkboxes = bodyRowCheckboxes(fixture);
      expect(checkboxes.length).toBe(2);
      expect(checkboxes[0].checked).toBe(true);
      expect(checkboxes[1].checked).toBe(false);
    });

    it('should_unmark_all_checkboxes_when_selected_is_empty', () => {
      const rows = [fullRow({ category: 'Rent' }), fullRow({ category: 'Groceries' })];
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('dataSource', rows);
      fixture.componentRef.setInput('selected', [rows[0]]);
      fixture.detectChanges();
      fixture.componentRef.setInput('selected', []);
      fixture.detectChanges();

      const checkboxes = bodyRowCheckboxes(fixture);
      expect(checkboxes.every(cb => !cb.checked)).toBe(true);
    });
  });

  // [AC7 / deleteRow output]
  describe('deleteRow output', () => {
    it('should_emit_deleteRow_with_dragged_row_when_drag_exceeds_delete_threshold', () => {
      const row = fullRow();
      fixture.componentRef.setInput('dataSource', [row]);
      fixture.detectChanges();

      let deleted: Expense | undefined;
      component.deleteRow.subscribe(r => (deleted = r));

      const rowDe = fixture.debugElement.query(By.css('tr[mat-row]'));
      const fakeDragEnd = {
        distance: { x: 150, y: 0 },
        source: { data: row, setFreeDragPosition: vi.fn(), reset: vi.fn() },
      } as unknown as CdkDragEnd<Expense>;
      rowDe.triggerEventHandler('cdkDragEnded', fakeDragEnd);

      expect(deleted).toEqual(row);
    });

    it('should_not_emit_deleteRow_when_drag_does_not_exceed_delete_threshold', () => {
      const row = fullRow();
      fixture.componentRef.setInput('dataSource', [row]);
      fixture.detectChanges();

      const deleteHandler = vi.fn();
      component.deleteRow.subscribe(deleteHandler);

      const rowDe = fixture.debugElement.query(By.css('tr[mat-row]'));
      const fakeDragEnd = {
        distance: { x: 10, y: 0 },
        source: { data: row, setFreeDragPosition: vi.fn(), reset: vi.fn() },
      } as unknown as CdkDragEnd<Expense>;
      rowDe.triggerEventHandler('cdkDragEnded', fakeDragEnd);

      expect(deleteHandler).not.toHaveBeenCalled();
    });

    /** Swipes the first row away. `remaining`, when given, is set from the `deleteRow` handler, as the Dashboard does. */
    function swipeAwayFirstRow(rows: Expense[], remaining?: Expense[]): { drag: CdkDrag; tr: HTMLElement } {
      fixture.componentRef.setInput('draggable', true);
      fixture.componentRef.setInput('dataSource', rows);
      fixture.detectChanges();
      const rowDe = fixture.debugElement.query(By.css('tr[mat-row]'));
      const drag = rowDe.injector.get(CdkDrag);
      vi.spyOn(drag, 'reset');
      if (remaining) fixture.componentInstance.deleteRow.subscribe(() => fixture.componentRef.setInput('dataSource', remaining));
      rowDe.triggerEventHandler('cdkDragEnded', { distance: { x: 150, y: 0 }, source: drag } as unknown as CdkDragEnd<Expense>);
      fixture.detectChanges();
      return { drag, tr: rowDe.nativeElement as HTMLElement };
    }

    it('keeps a removed swiped row off screen while it collapses, then removes it', async () => {
      // TestBed disables animate.leave unless a test asks for it.
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [ExpensesTableComponent], animationsEnabled: true });
      fixture = TestBed.createComponent(ExpensesTableComponent);
      fixture.detectChanges();
      const kept = fullRow({ category: 'Rent' });
      // The row leaves the data in the same change detection pass as the swipe.
      const { drag, tr } = swipeAwayFirstRow([fullRow(), kept], [kept]);

      expect(tr.classList).toContain('row-deleted');
      expect(drag.reset).not.toHaveBeenCalled();
      expect(tr.isConnected).toBe(true);
      expect(tr.classList).toContain('row-leave');

      expect(tr.getAnimations().map(animation => (animation as CSSAnimation).animationName)).toContainEqual(
        expect.stringMatching(/row-collapse$/),
      );

      await new Promise(resolve => setTimeout(resolve, 400));
      expect(tr.isConnected).toBe(false);
      expect(fixture.debugElement.queryAll(By.css('tr[mat-row]'))).toHaveLength(1);
    });

    it('removes a row that was not swiped without waiting for the row transitions', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [ExpensesTableComponent], animationsEnabled: true });
      fixture = TestBed.createComponent(ExpensesTableComponent);
      fixture.componentRef.setInput('dataSource', [fullRow()]);
      fixture.detectChanges();
      const tr = fixture.debugElement.query(By.css('tr[mat-row]')).nativeElement as HTMLElement;

      fixture.componentRef.setInput('dataSource', []);
      fixture.detectChanges();

      expect(getComputedStyle(tr).transitionDuration).toBe('0s');
      // The `.cdk-drag` transitions last 400 ms; with no transition, Angular removes the row in its next
      // animation frame callback. Wait for frames, not wall time, so a busy test run does not fail.
      const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
      await nextFrame();
      await nextFrame();
      expect(tr.isConnected).toBe(false);
    });

    it('brings a swiped row back when it stays in the data', () => {
      const row = fullRow();
      const { drag } = swipeAwayFirstRow([row]);

      fixture.componentRef.setInput('dataSource', [{ ...row }]);
      fixture.detectChanges();

      expect(drag.reset).toHaveBeenCalled();
    });
  });

  // [AC7 / cellClick output]
  describe('cellClick output', () => {
    it('should_emit_cellClick_payload_when_category_cell_is_clicked', () => {
      const row = fullRow({ category: 'Groceries' });
      fixture.componentRef.setInput('dataSource', [row]);
      fixture.detectChanges();

      let payload: { field: keyof Expense; cellData: unknown; rowData: Expense } | undefined;
      component.cellClick.subscribe(p => (payload = p));

      const categoryCell = fixture.debugElement.query(By.css('td.mat-column-category'));
      categoryCell.triggerEventHandler('click', null);

      expect(payload).toEqual({ field: 'category', cellData: 'Groceries', rowData: row });
    });
  });

  // [AC7 / selectionChange output]
  describe('selectionChange output', () => {
    it('should_emit_selectionChange_with_updated_selection_after_row_toggle', async () => {
      const row = fullRow();
      fixture.componentRef.setInput('selectable', true);
      fixture.componentRef.setInput('dataSource', [row]);
      fixture.detectChanges();

      const emitted: Array<ReadonlyArray<Expense>> = [];
      component.selectionChange.subscribe(value => emitted.push(value));

      const rowCheckbox = fixture.debugElement.query(By.css('td.mat-column-select mat-checkbox'));
      rowCheckbox.triggerEventHandler('change', null);

      expect(emitted.length).toBe(0); // delivery is deferred by one macrotask (`EventEmitter(true)`)
      await flushMacrotasks();

      expect(emitted.length).toBe(1);
      expect(emitted[0]).toEqual([row]);
    });
  });
});
