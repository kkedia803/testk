import * as XLSX from "xlsx";
import Papa from "papaparse";
import { ParseError } from "./errors";

export type Cell = string | number | boolean | null;
export type Rows = Cell[][];
export interface Sheet { name: string; rows: Rows }

export function readWorkbookSheets(buf: Buffer): Sheet[] {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: "buffer", cellDates: false });
  } catch {
    throw new ParseError("UNREADABLE", "This spreadsheet could not be opened. It may be corrupted or password-protected.", "Re-export the file from the source system and upload again.");
  }
  if (!wb.SheetNames.length) throw new ParseError("UNREADABLE", "The workbook has no sheets.");
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) as Rows,
  }));
}

export function readCsvRows(buf: Buffer): Rows {
  const text = buf.toString("utf8").replace(/^﻿/, "");
  const res = Papa.parse<string[]>(text, { skipEmptyLines: false });
  return res.data.map((r) => r.map((c) => (c === "" || c === undefined ? null : c)));
}

export const cellStr = (c: Cell | undefined): string => (c === null || c === undefined ? "" : String(c).trim());
export const isBlankRow = (r: Cell[]): boolean => r.every((c) => c === null || c === undefined || String(c).trim() === "");

export function sheetText(rows: Rows, maxRows = 40): string {
  return rows.slice(0, maxRows).map((r) => r.map(cellStr).join(" ")).join("\n").toLowerCase();
}
