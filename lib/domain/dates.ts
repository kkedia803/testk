import type { ISODate } from "./types";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const pad = (n: number) => String(n).padStart(2, "0");

export function toISO(y: number, m: number, d: number): ISODate {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function isValidYMD(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function excelSerialToISO(serial: number): ISODate {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return toISO(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Parses dd/mm/yyyy, dd-mm-yyyy, dd/mm/yy, 1-Oct-2026, 1-Oct-26, '14 Oct 2026, 08:42 PM', ISO, Excel serials. */
export function parseDate(input: unknown): ISODate | null {
  if (input === null || input === undefined || input === "") return null;
  if (input instanceof Date) {
    return toISO(input.getUTCFullYear(), input.getUTCMonth() + 1, input.getUTCDate());
  }
  if (typeof input === "number") {
    if (input > 20000 && input < 80000) return excelSerialToISO(input);
    return null;
  }
  const s = String(input).trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isValidYMD(y, mo, d) ? toISO(y, mo, d) : null;
  }
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return isValidYMD(y, mo, d) ? toISO(y, mo, d) : null;
  }
  m = s.match(/^(\d{1,2})[\s\-\/]([A-Za-z]{3})[A-Za-z]*[\s\-\/,]*(\d{2,4})/);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    const d = Number(m[1]);
    if (mo > 0 && isValidYMD(y, mo, d)) return toISO(y, mo, d);
  }
  if (/^\d{5}$/.test(s)) return excelSerialToISO(Number(s));
  return null;
}

export function epochDay(iso: ISODate): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/** b - a in days */
export function dayDiff(a: ISODate, b: ISODate): number {
  return epochDay(b) - epochDay(a);
}

export function addDays(iso: ISODate, n: number): ISODate {
  const d = new Date((epochDay(iso) + n) * 86400000);
  return toISO(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 = Monday ... 6 = Sunday */
export function weekday(iso: ISODate): number {
  const d = new Date(epochDay(iso) * 86400000);
  return (d.getUTCDay() + 6) % 7;
}

export function isoWeek(iso: ISODate): { year: number; week: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3); // Thursday of this week
  const isoYear = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const ftDay = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ftDay + 3);
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return { year: isoYear, week };
}

export function isoWeekId(iso: ISODate): string {
  const { year, week } = isoWeek(iso);
  return `${year}W${pad(week)}`;
}

export function mondayOf(iso: ISODate): ISODate {
  return addDays(iso, -weekday(iso));
}

const MONTH_LONG = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtDateShort(iso: ISODate | null | undefined): string {
  if (!iso) return "–";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_LONG[m - 1]} ${y}`;
}
export function fmtDDMMYYYY(iso: ISODate, sep = "/"): string {
  const [y, m, d] = iso.split("-");
  return `${d}${sep}${m}${sep}${y}`;
}
export function fmtDDMonYYYY(iso: ISODate): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}-${MONTH_LONG[m - 1]}-${y}`;
}
export { MONTH_LONG };
