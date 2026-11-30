// Date helpers on ISO strings (no timezone surprises: everything is a calendar date).

import { RETIREMENT_AGE, LAW_CONSTANTS, type ISODate } from '../params/il-pension';
import type { Sex } from '../model/types';

const parse = (d: ISODate) => {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day };
};
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export const yearOf = (d: ISODate) => parse(d).y;

/** Adds years+months, clamping the day (29.2 + 1y → 28.2). */
export function addYM(d: ISODate, years: number, months = 0): ISODate {
  const { y, m, day } = parse(d);
  const total = y * 12 + (m - 1) + years * 12 + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(day, daysInMonth(ny, nm)))}`;
}

export function addDays(d: ISODate, days: number): ISODate {
  const { y, m, day } = parse(d);
  return new Date(Date.UTC(y, m - 1, day + days)).toISOString().slice(0, 10);
}

export const maxDate = (...ds: ISODate[]) => ds.reduce((a, b) => (a > b ? a : b));
export const minDate = (...ds: ISODate[]) => ds.reduce((a, b) => (a < b ? a : b));

export function daysBetween(a: ISODate, b: ISODate): number {
  const pa = parse(a), pb = parse(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.day) - Date.UTC(pa.y, pa.m - 1, pa.day)) / 86_400_000);
}

/** Whole months from a to b (b ≥ a), counting a partial month as 0. */
export function monthsBetween(a: ISODate, b: ISODate): number {
  const pa = parse(a), pb = parse(b);
  let m = (pb.y - pa.y) * 12 + (pb.m - pa.m);
  if (pb.day < pa.day) m -= 1;
  return Math.max(0, m);
}

/** 'YYYY-MM' key for CPI lookups */
export const monthKey = (d: ISODate) => d.slice(0, 7);

// ---------------------------------------------------------------------------
// Retirement age — lookup table, never a formula (see params).
// ---------------------------------------------------------------------------
export interface RetirementAge {
  years: number;
  months: number;
  verified: boolean;
  source: string;
}

export function retirementAge(birthDate: ISODate, sex: Sex): RetirementAge {
  if (sex === 'male') {
    const r = RETIREMENT_AGE.men;
    return { years: r.years, months: r.months, verified: r.verified, source: r.source };
  }
  const row = RETIREMENT_AGE.women.find((r) => birthDate >= r.bornFrom && birthDate <= r.bornTo);
  if (!row) throw new Error(`אין שורה בטבלת גיל הפרישה לנשים עבור תאריך לידה ${birthDate}`);
  return { years: row.years, months: row.months, verified: row.verified, source: RETIREMENT_AGE.womenSource };
}

export const retirementDate = (birthDate: ISODate, sex: Sex) => {
  const a = retirementAge(birthDate, sex);
  return { date: addYM(birthDate, a.years, a.months), verified: a.verified };
};

export const absoluteAgeDate = (birthDate: ISODate) =>
  addYM(birthDate, RETIREMENT_AGE.absoluteAge.years, RETIREMENT_AGE.absoluteAge.months);

// ---------------------------------------------------------------------------
// Refund window: the 6 tax years before the current one.
// In Nov 2026 → 2020..2025. Year Y can be claimed until the end of Y+6
// (2020 → 31/12/2026). Deadline semantics flagged לאמת in params.
// The current year is not in the window: a refund request is filed after the
// year ends and Forms 106 are issued.
// ---------------------------------------------------------------------------
export function refundWindow(asOf: ISODate): { year: number; deadline: ISODate }[] {
  const current = yearOf(asOf);
  const n = LAW_CONSTANTS.refundWindowTaxYears.value;
  const out: { year: number; deadline: ISODate }[] = [];
  for (let y = current - n; y <= current - 1; y++) out.push({ year: y, deadline: `${y + n}-12-31` });
  return out;
}
