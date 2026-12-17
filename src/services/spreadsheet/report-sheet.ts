import { DATA_SHEET_TITLE_PREFIX } from 'src/constants/spreadsheets';

export type ReportOutcome = 'absent' | 'ready' | 'title-conflict' | 'roster-conflict';

export type SheetsRequest = gapi.client.sheets.Request;
export type Cell = gapi.client.sheets.CellData;

export interface ReportUpdate {
  outcome: ReportOutcome;
  requests: SheetsRequest[];
}

/** One report tab that Setup creates and keeps up to date. */
export interface ReportDefinition {
  title: string;
  /** The developer metadata value that marks the tab. */
  value: string;
  /** The zero-based index of the hidden column with the person names. */
  rosterColumn: number;
  create(sheetId: number, people: string[]): SheetsRequest[];
}

export const REPORT_KEY = 'exp_spsh.report';
export const AMOUNT_LABEL = 'Spending';
export const AMOUNT_FORMAT = { numberFormat: { type: 'NUMBER', pattern: '#,##0.00' } };
// Semicolons work in both decimal-comma and decimal-point workbooks.
/** The quoted `'data_<person>'!` prefix for the person in B1. */
export const SELECTED_TAB = `"'${DATA_SHEET_TITLE_PREFIX}"&SUBSTITUTE($B$1;"'";"''")&"'!"`;
export const BLANK = 'IFERROR(NA())';

/** The earliest numeric purchase date of the person in B1, or blank. `roster` is a range such as `$D:$D`. */
export function firstDateFormula(roster: string): string {
  return `=IFERROR(IF(AND($B$1<>"";OR(ARRAYFORMULA(EXACT($B$1;${roster}))));LET(purchase_dates;INDIRECT(${SELECTED_TAB}&"D:D");IF(COUNT(purchase_dates)>0;MIN(purchase_dates);${BLANK}));${BLANK}))`;
}

export function label(value: string): Cell {
  return { userEnteredValue: { stringValue: value } };
}

export function selector(source: string): Cell {
  return {
    dataValidation: { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: source }] }, strict: true, showCustomUi: true },
  };
}

/** A sheet name in a formula, quoted when it is not a plain word. */
export function sheetReference(title: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(title) ? title : `'${title.replace(/'/g, "''")}'`;
}

export function rosterUpdate(sheetId: number, column: number, people: string[]): SheetsRequest {
  // With a range, Sheets also clears old values below the last supplied row.
  const range = { sheetId, startColumnIndex: column, endColumnIndex: column + 1 };
  return { updateCells: { range, fields: 'userEnteredValue', rows: people.map(person => ({ values: [label(person)] })) } };
}

export function reportMetadata(sheetId: number, value: string): SheetsRequest {
  return {
    createDeveloperMetadata: {
      developerMetadata: { metadataKey: REPORT_KEY, metadataValue: value, visibility: 'DOCUMENT', location: { sheetId } },
    },
  };
}

/**
 * Finds the tab of a report by its developer metadata.
 * Returns the requests that refresh its person list, or that create it when it is missing and `createIfMissing` is true.
 * `reservedIds` are sheet IDs that other requests of the same batch use.
 */
export function reportUpdate(
  spreadsheet: gapi.client.sheets.Spreadsheet,
  createIfMissing: boolean,
  definition: ReportDefinition,
  reservedIds: number[] = [],
): ReportUpdate {
  const sheets = spreadsheet.sheets ?? [];
  const tags = sheets.flatMap(sheet =>
    (sheet.developerMetadata ?? [])
      .filter(tag => tag.metadataKey === REPORT_KEY && tag.metadataValue === definition.value)
      .map(tag => ({ tag, sheet })),
  );
  const report = tags[0]?.sheet;
  const people = sheets
    .filter(sheet => sheet !== report)
    .map(sheet => sheet.properties)
    .sort((left, right) => (left?.index ?? 0) - (right?.index ?? 0))
    .map(properties => properties?.title ?? '')
    .filter(title => title.startsWith(DATA_SHEET_TITLE_PREFIX))
    .map(title => title.slice(DATA_SHEET_TITLE_PREFIX.length))
    .filter(name => name.trim().length > 0);

  if (report) {
    const properties = report.properties;
    const rowCount = properties?.gridProperties?.rowCount;
    const tag = tags[0].tag;
    if (
      tags.length !== 1 ||
      tag.visibility !== 'DOCUMENT' ||
      properties?.sheetId === undefined ||
      tag.location?.sheetId !== properties.sheetId ||
      (properties.sheetType ?? 'GRID') !== 'GRID' ||
      definition.rosterColumn >= (properties.gridProperties?.columnCount ?? 0) ||
      !rowCount
    ) {
      return { outcome: 'roster-conflict', requests: [] };
    }
    const requests: SheetsRequest[] = [];
    if (people.length > rowCount) {
      requests.push({ appendDimension: { sheetId: properties.sheetId, dimension: 'ROWS', length: people.length - rowCount } });
    }
    requests.push(rosterUpdate(properties.sheetId, definition.rosterColumn, people));
    return { outcome: 'ready', requests };
  }

  if (sheets.some(sheet => sheet.properties?.title?.toLowerCase() === definition.title.toLowerCase())) {
    return { outcome: 'title-conflict', requests: [] };
  }
  if (!createIfMissing) return { outcome: 'absent', requests: [] };

  const usedIds = new Set([...sheets.map(sheet => sheet.properties?.sheetId), ...reservedIds]);
  let sheetId = 1;
  while (usedIds.has(sheetId)) sheetId++;
  return { outcome: 'ready', requests: definition.create(sheetId, people) };
}
