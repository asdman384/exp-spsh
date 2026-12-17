import {
  AMOUNT_FORMAT,
  AMOUNT_LABEL,
  BLANK,
  Cell,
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

const REPORT_TITLE = 'Years overview';
const REPORT_VALUE = 'years_spending_v1';
const YEARS = 3; // The two previous calendar years and the current year.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HEADER_ROW = 2; // Row 3: month header and one year per column.
const FIRST_MONTH_ROW = HEADER_ROW + 1; // Rows 4–15: January to December.
const TOTAL_ROW = FIRST_MONTH_ROW + MONTHS.length; // Row 16: year totals.
const ROSTER_COLUMN = 1 + YEARS + 1; // Years overview!F:F, after one empty column.
const FIRST_DATE_COLUMN = ROSTER_COLUMN + 1; // G1

export const YEARS_SPENDING_REPORT: ReportDefinition = {
  title: REPORT_TITLE,
  value: REPORT_VALUE,
  rosterColumn: ROSTER_COLUMN,
  create: createReport,
};

export function yearsSpendingReportUpdate(
  spreadsheet: gapi.client.sheets.Spreadsheet,
  createIfMissing: boolean,
  reservedIds: number[] = [],
): ReportUpdate {
  return reportUpdate(spreadsheet, createIfMissing, YEARS_SPENDING_REPORT, reservedIds);
}

function columnLetter(column: number): string {
  return String.fromCharCode(65 + column);
}

/** Years ago for a year column: the oldest year comes first and the current year comes last. */
function yearsAgo(column: number): number {
  return YEARS - column;
}

function yearHeader(column: number): Cell {
  return { userEnteredValue: { formulaValue: `=TEXT(YEAR(TODAY())-${yearsAgo(column)};"0")` } };
}

function amount(column: number, month: number): Cell {
  const firstDate = `$${columnLetter(FIRST_DATE_COLUMN)}$1`;
  const outsideHistory = `OR($B$1="";NOT(ISNUMBER(${firstDate}));${firstDate}>=month_end;month_start>TODAY())`;
  const matchingAmounts = `FILTER(INDIRECT(tab_ref&"C:C");purchase_dates>=month_start;purchase_dates<month_end)`;
  const total = `LET(tab_ref;${SELECTED_TAB};purchase_dates;INDIRECT(tab_ref&"D:D");IFNA(SUM(${matchingAmounts});0))`;
  return {
    userEnteredValue: {
      formulaValue: `=LET(month_start;DATE(YEAR(TODAY())-${yearsAgo(column)};${month + 1};1);month_end;EDATE(month_start;1);IF(${outsideHistory};${BLANK};${total}))`,
    },
    userEnteredFormat: AMOUNT_FORMAT,
  };
}

function yearTotal(column: number): Cell {
  const letter = columnLetter(column);
  const amounts = `${letter}${FIRST_MONTH_ROW + 1}:${letter}${TOTAL_ROW}`;
  return { userEnteredValue: { formulaValue: `=IF(COUNT(${amounts});SUM(${amounts});"")` }, userEnteredFormat: AMOUNT_FORMAT };
}

const yearColumns = Array.from({ length: YEARS }, (_, i) => i + 1); // B, C, D

function createReport(sheetId: number, people: string[]): SheetsRequest[] {
  const rows: gapi.client.sheets.RowData[] = [
    {
      values: [label('user'), selector(`=${sheetReference(REPORT_TITLE)}!$${columnLetter(ROSTER_COLUMN)}:$${columnLetter(ROSTER_COLUMN)}`)],
    },
    {},
    { values: [label('Month'), ...yearColumns.map(yearHeader)] },
    ...MONTHS.map((name, month) => ({ values: [label(name), ...yearColumns.map(column => amount(column, month))] })),
    { values: [label('Year total'), ...yearColumns.map(yearTotal)] },
  ];
  const chartRange = { sheetId, startRowIndex: HEADER_ROW, endRowIndex: TOTAL_ROW };
  const column = (index: number) => ({ sourceRange: { sources: [{ ...chartRange, startColumnIndex: index, endColumnIndex: index + 1 }] } });
  const lastMonthRow = TOTAL_ROW - 1;
  const lastAmounts = {
    sheetId,
    startRowIndex: lastMonthRow,
    endRowIndex: lastMonthRow + 1,
    startColumnIndex: 1,
    endColumnIndex: 1 + YEARS,
  };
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
        start: { sheetId, rowIndex: 0, columnIndex: FIRST_DATE_COLUMN },
        fields: 'userEnteredValue',
        rows: [
          {
            values: [
              { userEnteredValue: { formulaValue: firstDateFormula(`$${columnLetter(ROSTER_COLUMN)}:$${columnLetter(ROSTER_COLUMN)}`) } },
            ],
          },
        ],
      },
    },
    rosterUpdate(sheetId, ROSTER_COLUMN, people),
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: ROSTER_COLUMN, endIndex: FIRST_DATE_COLUMN + 1 },
        properties: { hiddenByUser: true },
        fields: 'hiddenByUser',
      },
    },
    // Sheets discards the series style and axis title when all amounts are blank at chart creation.
    // Give it numeric cells to infer the series types, then restore the formulas in the same atomic batch.
    { repeatCell: { range: lastAmounts, cell: { userEnteredValue: { numberValue: 0 } }, fields: 'userEnteredValue' } },
    {
      addChart: {
        chart: {
          position: { overlayPosition: { anchorCell: { sheetId, rowIndex: TOTAL_ROW + 2, columnIndex: 0 } } },
          spec: {
            title: 'Spending by year',
            hiddenDimensionStrategy: 'SHOW_ALL',
            basicChart: {
              chartType: 'LINE',
              headerCount: 1,
              interpolateNulls: false,
              legendPosition: 'BOTTOM_LEGEND',
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Month' },
                { position: 'LEFT_AXIS', title: AMOUNT_LABEL },
              ],
              domains: [{ domain: column(0) }],
              series: yearColumns.map(index => ({
                series: column(index),
                targetAxis: 'LEFT_AXIS',
                pointStyle: { shape: 'CIRCLE', size: 6 },
              })),
            },
          },
        },
      },
    },
    { updateCells: { range: lastAmounts, fields: 'userEnteredValue', rows: [{ values: rows[lastMonthRow].values!.slice(1) }] } },
  ];
}
