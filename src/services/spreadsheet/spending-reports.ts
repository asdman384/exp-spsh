import { categorySpendingReportUpdate } from './category-spending-report';
import { ReportOutcome, ReportUpdate } from './report-sheet';
import { yearsSpendingReportUpdate } from './years-spending-report';

export type { ReportOutcome } from './report-sheet';

// The first outcome in this list that a report has is the outcome of all reports.
const PRIORITY: ReportOutcome[] = ['roster-conflict', 'title-conflict', 'absent', 'ready'];

/**
 * The Overview and Years overview tabs in one batch.
 * When a report has a conflict, nothing is written, so the user resolves the conflict and retries both.
 */
export function spendingReportsUpdate(spreadsheet: gapi.client.sheets.Spreadsheet, createIfMissing: boolean): ReportUpdate {
  const overview = categorySpendingReportUpdate(spreadsheet, createIfMissing);
  const reservedIds = overview.requests.flatMap(request => request.addSheet?.properties?.sheetId ?? []);
  const years = yearsSpendingReportUpdate(spreadsheet, createIfMissing, reservedIds);
  const outcome = PRIORITY.find(value => value === overview.outcome || value === years.outcome) ?? 'ready';
  const conflict = outcome === 'roster-conflict' || outcome === 'title-conflict';
  return { outcome, requests: conflict ? [] : [...overview.requests, ...years.requests] };
}
