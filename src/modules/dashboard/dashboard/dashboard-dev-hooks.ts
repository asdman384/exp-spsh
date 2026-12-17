import { DestroyRef, inject, isDevMode } from '@angular/core';

/** Global name of the development hooks object. Call it from DevTools or the DevTools MCP `evaluate_script`. */
export const DEV_HOOKS_KEY = 'expDev';

export interface DashboardDevHooks {
  /** Go to the previous day. Returns the new date as `YYYY-MM-DD`. */
  prev(): string;
  /** Go to the next day. Returns the new date as `YYYY-MM-DD`. */
  next(): string;
  /** Move the date by `days` (negative is back). Returns the new date as `YYYY-MM-DD`. */
  shift(days: number): string;
  /** Set the date from `YYYY-MM-DD`. Returns the new date as `YYYY-MM-DD`. */
  setDate(isoDate: string): string;
  /** Return the selected date as `YYYY-MM-DD`. */
  date(): string;
}

interface DashboardDevTarget {
  currentDate(): Date;
  shiftDate(days: number): void;
  selectDate(date: Date): void;
}

interface DevHooksHost {
  [DEV_HOOKS_KEY]?: { dashboard?: DashboardDevHooks };
}

export function toIsoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Registers `window.expDev.dashboard` in development builds only.
 * The hooks are removed when the dashboard is destroyed.
 * Must be called in an injection context.
 */
export function registerDashboardDevHooks(target: DashboardDevTarget): void {
  if (!isDevMode()) return;
  const host = globalThis as DevHooksHost;
  const current = () => toIsoDay(target.currentDate());
  const hooks: DashboardDevHooks = {
    prev: () => (target.shiftDate(-1), current()),
    next: () => (target.shiftDate(1), current()),
    shift: days => (target.shiftDate(Math.trunc(days)), current()),
    setDate: isoDate => {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
      if (!match) throw new Error(`expDev.dashboard.setDate: expected YYYY-MM-DD, got "${isoDate}"`);
      target.selectDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      return current();
    },
    date: current,
  };
  host[DEV_HOOKS_KEY] = { ...host[DEV_HOOKS_KEY], dashboard: hooks };

  inject(DestroyRef).onDestroy(() => {
    const registry = host[DEV_HOOKS_KEY];
    if (registry?.dashboard === hooks) delete registry.dashboard;
  });
}
