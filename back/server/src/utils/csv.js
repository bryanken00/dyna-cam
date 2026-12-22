/**
 * CSV exports (the audit trail, PLAN-015's payout lines).
 *
 * Spreadsheet apps evaluate a cell starting with =, +, -, @, TAB or CR as a formula.
 * RFC4180 quoting does NOT prevent this — Excel strips the quotes and still evaluates
 * the leading character. Exported rows carry user-controlled text (names, descriptions,
 * metadata), so a crafted value could run a formula on whoever opens the export.
 * Neutralise it with a leading apostrophe, which spreadsheets consume as a "treat as
 * text" marker. A real number is written as it is (a negative amount stays a number).
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** One cell: RFC4180-ish quoting, formulas neutralised, embedded quotes doubled. */
export const csvCell = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  const safe = FORMULA_TRIGGER.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** A whole file: a BOM (so Excel opens UTF-8 correctly), the header, then the rows. */
export const toCsv = (header, rows) =>
  `﻿${header.map(csvCell).join(",")}\n${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;

/** Send `csv` as a download named `filename`. */
export const sendCsv = (res, filename, csv) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.status(200).send(csv);
};
