import { AsyncPipe, DatePipe } from '@angular/common';
import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule, NgForm, NgModel } from '@angular/forms';
import { FormField, form, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DATE_FORMATS, MAT_DATE_LOCALE, MAT_NATIVE_DATE_FORMATS, MatNativeDateModule } from '@angular/material/core';
import { MatDatepicker, MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Store } from '@ngrx/store';
import { AppActions, currentSheetSelector } from 'src/@state';
import { TIME_FORMAT } from 'src/constants';
import { ExpenseTableRow, Sheet } from 'src/shared/models';
import { ExpensesTableComponent, SkeletonComponent } from 'src/shared/components';
import { VoiceRecordButtonComponent } from 'src/shared/components/voice-record-button/voice-record-button.component';
import { DashboardPageViewModel } from './dashboard-page.view-model';
import { ReceiptPhotoButtonComponent } from 'src/shared/components/receipt-photo-button/receipt-photo-button.component';
import { ReceiptReaderService } from 'src/shared/components/receipt-photo-button/receipt-reader.service';
import { parseAmount } from './parse-amount';
import { registerDashboardDevHooks } from './dashboard-dev-hooks';

@Component({
  selector: 'dashboard-page',
  templateUrl: './dashboard-page.container.html',
  styleUrl: './dashboard-page.container.scss',
  imports: [
    FormField,
    FormsModule,
    AsyncPipe,
    DatePipe,
    MatButtonModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatNativeDateModule,
    MatSelectModule,
    ExpensesTableComponent,
    SkeletonComponent,
    VoiceRecordButtonComponent,
    ReceiptPhotoButtonComponent,
  ],
  providers: [
    DashboardPageViewModel,
    ReceiptReaderService,
    { provide: MAT_DATE_LOCALE, useValue: 'en-GB' },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: {
          ...MAT_NATIVE_DATE_FORMATS.display,
          dateInput: {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          } as Intl.DateTimeFormatOptions,
        },
      },
    },
  ],
})
export class DashboardPageContainer {
  protected readonly selectedSheet = inject(Store).selectSignal(currentSheetSelector);
  readonly captureMode = input(false);
  private datePointer: { id: number; x: number; y: number } | null = null;
  private suppressDateClick = false;
  private readonly viewModel = inject(DashboardPageViewModel);
  protected readonly loading$ = this.viewModel.loading$;
  protected readonly sheets$ = this.viewModel.sheets$;
  protected readonly categories$ = this.viewModel.categories$;
  protected readonly expenses = this.viewModel.expenses;
  protected readonly summary = this.viewModel.summary;
  protected readonly totalsLoading = this.viewModel.totalsLoading;
  protected readonly expenseModel = this.viewModel.expenseModel;
  protected readonly timeFormat = TIME_FORMAT;
  protected readonly minDate = new Date(new Date().getFullYear(), 0, 1);
  protected readonly amountText = signal<string | null>(null);
  private readonly amountInput = viewChild<NgModel>('amountInput');
  private readonly ngForm = viewChild(NgForm);
  private readonly dateOverlay = viewChild<ElementRef<HTMLElement>>('dateOverlay');
  protected readonly amountPattern = /\s*-?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:\s*\+\s*-?(?:\d+(?:[.,]\d*)?|[.,]\d+))*\s*/;

  protected onAmountInput(text: string): void {
    this.amountText.set(text);
    this.expenseModel.update(value => ({ ...value, amount: parseAmount(text) }));
  }

  protected finishAmount(): void {
    const amount = this.expenseModel().amount;
    if (amount !== null) this.amountText.set(amount.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 }));
  }

  protected readonly expenseForm = form(this.expenseModel, p => {
    required(p.date);
    required(p.sheet);
    required(p.amount);
    required(p.category);
  });

  constructor() {
    inject(Store).dispatch(AppActions.setTitle({ title: 'Dashboard', icon: 'dashboard' }));
    registerDashboardDevHooks({
      currentDate: () => this.expenseModel().date,
      // shiftDate subtracts its argument; the hooks use a positive value to go forward.
      shiftDate: days => this.shiftDate(-days, this.dateOverlay()?.nativeElement),
      selectDate: date => this.onDateChange(date),
    });
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.expenseForm().valid() && this.viewModel.saveExpense()) {
      this.amountText.set(null);
      this.amountInput()?.reset('');
      // Material shows errors on a submitted form; clear the submitted state so the empty amount stays error-free.
      this.ngForm()?.resetForm();
      this.expenseForm().reset(this.expenseModel());
    }
  }

  protected onSheetChange(sheet: Sheet): void {
    this.viewModel.changeSheet(sheet);
  }

  protected onDateChange(date: Date): void {
    this.viewModel.changeDate(date);
  }

  protected startDateSwipe(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0) return;
    this.suppressDateClick = false;
    this.datePointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected finishDateSwipe(event: PointerEvent, overlay: HTMLElement): void {
    const start = this.datePointer;
    if (!start || start.id !== event.pointerId) return;
    this.datePointer = null;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    this.suppressDateClick = Math.hypot(x, y) > 8;
    if (Math.abs(x) >= 40 && Math.abs(x) > Math.abs(y)) {
      this.onDateSwipe(x > 0 ? 'left' : 'right', overlay);
    }
  }

  protected cancelDateSwipe(): void {
    if (!this.datePointer) return;
    this.datePointer = null;
    this.suppressDateClick = true;
  }

  protected openDateCalendar(event: MouseEvent, picker: MatDatepicker<Date>): void {
    if (event.detail === 0 || !this.suppressDateClick) {
      picker.open();
    }
    this.suppressDateClick = false;
  }

  protected onDateSwipe(direction: 'left' | 'right', overlay: HTMLElement): void {
    this.shiftDate(direction === 'left' ? 1 : -1, overlay);
  }

  private shiftDate(days: number, overlay: HTMLElement | undefined): void {
    if (days === 0) return;
    const date = new Date(this.expenseModel().date);
    date.setDate(date.getDate() - days);
    this.onDateChange(date);
    if (!overlay) return;
    overlay.getAnimations().forEach(animation => animation.cancel());
    const positions = days > 0 ? ['100% 0', '0% 0'] : ['0% 0', '100% 0'];
    overlay.animate(
      [
        { backgroundPosition: positions[0], opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { backgroundPosition: positions[1], opacity: 0 },
      ],
      { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450, easing: 'ease-out' },
    );
  }

  protected loadCategories(): void {
    this.viewModel.loadCategories();
  }

  protected clearComment(): void {
    this.viewModel.clearComment();
  }

  protected handleDeleteExpense(expense: ExpenseTableRow): void {
    this.viewModel.deleteExpense(expense);
  }
}
