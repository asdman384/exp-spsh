import { yearsSpendingReportUpdate } from './years-spending-report';

describe('yearsSpendingReportUpdate()', () => {
  const personalTabs: gapi.client.sheets.Sheet[] = [
    { properties: { sheetId: 1, title: 'data_Alex', index: 0 } },
    { properties: { sheetId: 2, title: "data_O'Brien", index: 1 } },
  ];
  const rosterRows = ['Alex', "O'Brien"].map(stringValue => ({ values: [{ userEnteredValue: { stringValue } }] }));

  it('returns absent without requests when it may not create the report', () => {
    expect(yearsSpendingReportUpdate({ sheets: personalTabs }, false)).toEqual({ outcome: 'absent', requests: [] });
  });

  it('skips reserved sheet IDs', () => {
    const { requests } = yearsSpendingReportUpdate({ sheets: personalTabs }, true, [3]);
    expect(requests[0].addSheet?.properties?.sheetId).toBe(4);
  });

  it('creates a person selector, 12 months for 3 years, year totals and a chart with one line for each year', () => {
    const { outcome, requests } = yearsSpendingReportUpdate({ sheets: personalTabs }, true);
    expect(outcome).toBe('ready');
    expect(requests.map(request => Object.keys(request)[0])).toEqual([
      'addSheet',
      'createDeveloperMetadata',
      'updateCells',
      'updateCells',
      'updateCells',
      'updateDimensionProperties',
      'repeatCell',
      'addChart',
      'updateCells',
    ]);
    expect(requests[0].addSheet?.properties).toMatchObject({ sheetId: 3, title: 'Years overview' });
    expect(requests[1].createDeveloperMetadata?.developerMetadata).toEqual({
      metadataKey: 'exp_spsh.report',
      metadataValue: 'years_spending_v1',
      visibility: 'DOCUMENT',
      location: { sheetId: 3 },
    });

    const rows = requests[2].updateCells!.rows!;
    expect(rows).toHaveLength(16);
    expect(rows[0].values![1].dataValidation?.condition).toEqual({
      type: 'ONE_OF_RANGE',
      values: [{ userEnteredValue: "='Years overview'!$F:$F" }],
    });
    expect(rows[2].values!.map(cell => cell.userEnteredValue?.formulaValue ?? cell.userEnteredValue?.stringValue)).toEqual([
      'Month',
      '=TEXT(YEAR(TODAY())-2;"0")',
      '=TEXT(YEAR(TODAY())-1;"0")',
      '=TEXT(YEAR(TODAY())-0;"0")',
    ]);
    expect(rows.slice(3, 15).map(row => row.values![0].userEnteredValue?.stringValue)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
    const march2YearsAgo = rows[5].values![1];
    expect(march2YearsAgo.userEnteredFormat?.numberFormat).toEqual({ type: 'NUMBER', pattern: '#,##0.00' });
    const formula = march2YearsAgo.userEnteredValue!.formulaValue!;
    for (const text of ['DATE(YEAR(TODAY())-2;3;1)', 'EDATE(month_start;1)', '$G$1', 'month_start>TODAY()', '"C:C"', '"D:D"']) {
      expect(formula).toContain(text);
    }
    // All categories and no debt.
    expect(formula).not.toContain('"A:A"');
    expect(formula).not.toContain('"E:E"');
    expect(rows[15].values!.map(cell => cell.userEnteredValue?.formulaValue ?? cell.userEnteredValue?.stringValue)).toEqual([
      'Year total',
      '=IF(COUNT(B4:B15);SUM(B4:B15);"")',
      '=IF(COUNT(C4:C15);SUM(C4:C15);"")',
      '=IF(COUNT(D4:D15);SUM(D4:D15);"")',
    ]);

    expect(requests[3].updateCells?.start).toEqual({ sheetId: 3, rowIndex: 0, columnIndex: 6 });
    expect(requests[3].updateCells?.rows![0].values![0].userEnteredValue?.formulaValue).toContain('EXACT($B$1;$F:$F)');
    expect(requests[4].updateCells).toEqual({
      range: { sheetId: 3, startColumnIndex: 5, endColumnIndex: 6 },
      fields: 'userEnteredValue',
      rows: rosterRows,
    });
    expect(requests[5].updateDimensionProperties?.range).toEqual({ sheetId: 3, dimension: 'COLUMNS', startIndex: 5, endIndex: 7 });

    const lastAmounts = { sheetId: 3, startRowIndex: 14, endRowIndex: 15, startColumnIndex: 1, endColumnIndex: 4 };
    expect(requests[6].repeatCell).toEqual({
      range: lastAmounts,
      cell: { userEnteredValue: { numberValue: 0 } },
      fields: 'userEnteredValue',
    });
    expect(requests[8].updateCells).toEqual({
      range: lastAmounts,
      fields: 'userEnteredValue',
      rows: [{ values: rows[14].values!.slice(1) }],
    });

    const chart = requests[7].addChart!.chart!;
    expect(chart.position?.overlayPosition?.anchorCell).toEqual({ sheetId: 3, rowIndex: 17, columnIndex: 0 });
    const source = (column: number) => ({
      sourceRange: { sources: [{ sheetId: 3, startRowIndex: 2, endRowIndex: 15, startColumnIndex: column, endColumnIndex: column + 1 }] },
    });
    expect(chart.spec?.basicChart).toMatchObject({
      chartType: 'LINE',
      headerCount: 1,
      legendPosition: 'BOTTOM_LEGEND',
      domains: [{ domain: source(0) }],
      series: [1, 2, 3].map(column => ({ series: source(column), targetAxis: 'LEFT_AXIS' })),
    });
  });

  it('refreshes the person list of an existing report', () => {
    const report: gapi.client.sheets.Sheet = {
      properties: { sheetId: 9, title: 'Renamed', gridProperties: { rowCount: 1, columnCount: 10 } },
      developerMetadata: [
        { metadataKey: 'exp_spsh.report', metadataValue: 'years_spending_v1', visibility: 'DOCUMENT', location: { sheetId: 9 } },
      ],
    };
    expect(yearsSpendingReportUpdate({ sheets: [report, ...personalTabs] }, false)).toEqual({
      outcome: 'ready',
      requests: [
        { appendDimension: { sheetId: 9, dimension: 'ROWS', length: 1 } },
        { updateCells: { range: { sheetId: 9, startColumnIndex: 5, endColumnIndex: 6 }, fields: 'userEnteredValue', rows: rosterRows } },
      ],
    });
  });
});
