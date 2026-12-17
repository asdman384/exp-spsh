import { CATEGORIES_SHEET_TITLE } from 'src/constants/spreadsheets';

import {
  AMOUNT_FORMAT,
  AMOUNT_LABEL,
  BLANK,
  ReportDefinition,
  ReportUpdate,
  SELECTED_TAB,
  SheetsRequest,
  firstDateFormula,
  label,
  reportMetadata,
  reportUpdate,
  rosterUpdate,
  selector,
  sheetReference,
} from './report-sheet';

export type { ReportOutcome } from './report-sheet';

const REPORT_TITLE = 'Overview';
const REPORT_MONTHS = 13; // The 12 previous calendar months and the current month.
const REPORT_VALUE = 'category_spending_v1';
const ROSTER_COLUMN = 3; // Overview!D:D

export const CATEGORY_SPENDING_REPORT: ReportDefinition = {
  title: REPORT_TITLE,
  value: REPORT_VALUE,
  rosterColumn: ROSTER_COLUMN,
  create: createReport,
};

export function categorySpendingReportUpdate(
  spreadsheet: gapi.client.sheets.Spreadsheet,
  createIfMissing: boolean,
  reservedIds: number[] = [],
): ReportUpdate {
  return reportUpdate(spreadsheet, createIfMissing, CATEGORY_SPENDING_REPORT, reservedIds);
}

const FIRST_DATE = firstDateFormula('$D:$D');

function monthRow(row: number): gapi.client.sheets.RowData {
  const start = `A${row}`;
  const end = `EDATE(${start};1)`;
  const month = row === 5 ? `=EOMONTH(TODAY();-${REPORT_MONTHS})+1` : `=EDATE(A${row - 1};1)`;
  const outsideHistory = `OR($B$1="";$B$2="";NOT(ISNUMBER($E$1));$E$1>=${end})`;
  const matchingRows = `FILTER(INDIRECT(tab_ref&"C:C");ARRAYFORMULA(EXACT(INDIRECT(tab_ref&"A:A");$B$2));purchase_dates>=${start};purchase_dates<${end})`;
  const total = `LET(tab_ref;${SELECTED_TAB};purchase_dates;INDIRECT(tab_ref&"D:D");IFNA(SUM(${matchingRows});0))`;
  return {
    values: [
      { userEnteredValue: { formulaValue: month }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'mmm yyyy' } } },
      {
        userEnteredValue: { formulaValue: `=IF(${outsideHistory};${BLANK};${total})` },
        userEnteredFormat: AMOUNT_FORMAT,
      },
    ],
  };
}

function createReport(sheetId: number, people: string[]): SheetsRequest[] {
  const chartRange = { sheetId, startRowIndex: 3, endRowIndex: 4 + REPORT_MONTHS };
  const domain = { sourceRange: { sources: [{ ...chartRange, startColumnIndex: 4, endColumnIndex: 5 }] } };
  const series = { sourceRange: { sources: [{ ...chartRange, startColumnIndex: 1, endColumnIndex: 2 }] } };
  const lastAmount = { ...chartRange, startRowIndex: chartRange.endRowIndex - 1, startColumnIndex: 1, endColumnIndex: 2 };
  const monthlyAmounts = `B5:B${chartRange.endRowIndex}`;
  const rows: gapi.client.sheets.RowData[] = [
    { values: [label('user'), selector(`=${sheetReference(REPORT_TITLE)}!$D:$D`)] },
    { values: [label('Category'), selector(`=${CATEGORIES_SHEET_TITLE}!$A:$A`)] },
    {
      values: [
        label('Period total'),
        { userEnteredValue: { formulaValue: `=IF(COUNT(${monthlyAmounts});SUM(${monthlyAmounts});"")` }, userEnteredFormat: AMOUNT_FORMAT },
      ],
    },
    { values: [label('Month'), label(AMOUNT_LABEL)] },
    ...Array.from({ length: REPORT_MONTHS }, (_, month) => monthRow(5 + month)),
  ];
  return [
    {
      addSheet: {
        properties: { sheetId, title: REPORT_TITLE, gridProperties: { rowCount: Math.max(40, people.length), columnCount: 10 } },
      },
    },
    reportMetadata(sheetId, REPORT_VALUE),
    {
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        fields: 'userEnteredValue,userEnteredFormat.numberFormat,dataValidation',
        rows,
      },
    },
    {
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 4 },
        fields: 'userEnteredValue',
        rows: [
          { values: [{ userEnteredValue: { formulaValue: FIRST_DATE } }] },
          {},
          {},
          { values: [label('Month')] },
          // A categorical domain gives each month its own tick, including the last month.
          ...Array.from({ length: REPORT_MONTHS }, (_, i) => ({
            values: [{ userEnteredValue: { formulaValue: `=TEXT(A${5 + i};"mmm yyyy")` } }],
          })),
        ],
      },
    },
    rosterUpdate(sheetId, ROSTER_COLUMN, people),
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: 3, endIndex: 5 },
        properties: { hiddenByUser: true },
        fields: 'hiddenByUser',
      },
    },
    // Sheets discards the series style and axis title when all amounts are blank at chart creation.
    // Give it a numeric cell to infer the series type, then restore the formula in the same atomic batch.
    { repeatCell: { range: lastAmount, cell: { userEnteredValue: { numberValue: 0 } }, fields: 'userEnteredValue' } },
    {
      addChart: {
        chart: {
          position: { overlayPosition: { anchorCell: { sheetId, rowIndex: chartRange.endRowIndex + 1, columnIndex: 0 } } },
          spec: {
            title: 'Spending by category',
            hiddenDimensionStrategy: 'SHOW_ALL',
            basicChart: {
              chartType: 'LINE',
              headerCount: 1,
              interpolateNulls: false,
              legendPosition: 'NO_LEGEND',
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Month' },
                { position: 'LEFT_AXIS', title: AMOUNT_LABEL },
              ],
              domains: [{ domain }],
              series: [{ series, targetAxis: 'LEFT_AXIS', pointStyle: { shape: 'CIRCLE', size: 6 } }],
            },
          },
        },
      },
    },
    { repeatCell: { range: lastAmount, cell: rows[chartRange.endRowIndex - 1].values![1], fields: 'userEnteredValue' } },
  ];
}
