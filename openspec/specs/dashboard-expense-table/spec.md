# dashboard-expense-table Specification

## Purpose

Defines how the dashboard expense table lays out its columns, so that the column boundaries stay in place when the user adds, removes, or changes expense rows.

## Requirements

### Requirement: Static Category column width

The dashboard expense table SHALL give the Category column a width that does not depend on the content of the rows. Adding, removing, or changing a row SHALL NOT change the Category column width.

#### Scenario: Add an expense with a long category name

- **GIVEN** the dashboard table shows expenses with short category names
- **WHEN** the user adds an expense with a category name longer than all names in the table
- **THEN** the Category column width stays the same as before the addition

#### Scenario: Remove the expense with the longest category name

- **GIVEN** the dashboard table shows an expense with the longest category name
- **WHEN** the user deletes that expense
- **THEN** the Category column width stays the same as before the deletion

#### Scenario: Debt column appears

- **GIVEN** no dashboard expense is in debt, so the Debt column is not shown
- **WHEN** the user adds an expense that is in debt
- **THEN** the Debt column appears and the Category column width stays the same

### Requirement: Static Comment column width

When the set of visible columns does not change, the dashboard expense table SHALL keep the Comment column width the same after the user adds, removes, or changes a row. The Comment column SHALL fill the table width that the other columns do not use.

#### Scenario: Add an expense with a long comment

- **GIVEN** the dashboard table shows the Comment column
- **WHEN** the user adds an expense with a comment longer than all comments in the table
- **THEN** the Comment column width stays the same as before the addition

#### Scenario: Add an expense with a large amount

- **GIVEN** the dashboard table shows the Comment column
- **WHEN** the user adds an expense with an amount that has more digits than all amounts in the table
- **THEN** the Comment column width stays the same as before the addition

#### Scenario: Comment column fills the free width

- **WHEN** the dashboard table shows the Category, Amount, and Comment columns
- **THEN** the table occupies the full available width and the Comment column takes the width that the other columns do not use

### Requirement: Long text stays inside its column

The dashboard expense table SHALL keep long category names and long comments inside their columns. Long text SHALL NOT make the table wider than the available width.

#### Scenario: Long category name without spaces

- **WHEN** a dashboard expense has a category name that is wider than the Category column and has no spaces
- **THEN** the name wraps inside the Category column and the table does not get wider

#### Scenario: Long comment

- **WHEN** a dashboard expense has a comment that is longer than two lines in the Comment column
- **THEN** the comment shows at most two lines inside the Comment column and the full text is available in the tooltip

### Requirement: Statistics tables keep content-based layout

The fixed column layout SHALL apply only to the dashboard expense table. The Statistics month summary and the category entries table SHALL keep their current layout.

#### Scenario: Open Statistics

- **WHEN** the user opens the Statistics page
- **THEN** the month summary and the category entries table size their columns from their content, as before this change
