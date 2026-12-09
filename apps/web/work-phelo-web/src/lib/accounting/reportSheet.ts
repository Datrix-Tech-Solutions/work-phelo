/** A spreadsheet cell: text, an amount, or a percentage (0–100). */
export type SheetCell = string | number | { percent: number } | null;

export type SheetRow = {
  cells: SheetCell[];
  bold?: boolean;
  /** Indent level of the first text column. */
  indent?: number;
};

/** One report laid out as a worksheet. */
export type ReportSheet = {
  /** Tab name: 31 characters at most. */
  name: string;
  title: string;
  companyName: string;
  metaLines: string[];
  columns: string[];
  /** Column widths, in characters, matching `columns`. */
  widths: number[];
  /** Which column the row indent applies to. */
  indentColumn: number;
  rows: SheetRow[];
};
