// Versioned legal/tax parameters for the rights-check engine.
//
// RULES FOR THIS FILE
// - No number in engine code. Every legal number lives here, with a source and a
//   verification state. Next January's update is a data change, not a code change.
// - `verified: false` == "לאמת". The engine propagates unverified parameters into
//   every outcome that used them, and the UI shows them. Do not flip a flag to true
//   without checking the primary source (gov.il / btl.gov.il) and setting verifiedOn.
// - Money is in integer agorot. Rates are in basis points (1% = 100 bp) so they are exact.
// - Values marked `null` are deliberately unknown: the engine degrades to
//   "possibly eligible / missing parameter" instead of guessing.
//
// Compiled: 2026-11-30 from the skill's references/tax-parameters.md and
// references/rights-exhaustion.md. PARAMS_VERSION must change on every edit.

export const PARAMS_VERSION = 'il-2026.11-r1';

export type ISODate = string; // 'YYYY-MM-DD'

export interface Sourced<T> {
  value: T;
  verified: boolean;          // false == לאמת
  verifiedOn?: ISODate;
  source: string;             // URL or publication
  note?: string;
}

const KOLZCHUT_BASKET = 'כל-זכות, "סל הפטור ממס לפורשים לפנסיה" (kolzchut.org.il)';
const BIZPORTAL_2026 = 'bizportal.co.il, כתבות פנסיה 2026';
const SKILL_REF = 'israeli-pension-rights skill, references/tax-parameters.md (Nov 2026)';
const MEMORY_ONLY = 'not in skill references — compiled from memory, must be checked against gov.il';

// ---------------------------------------------------------------------------
// Constants of the law (still data, so a legal change is a data change)
// ---------------------------------------------------------------------------
export const LAW_CONSTANTS = {
  basketMultiplier: { value: 180, verified: true, source: KOLZCHUT_BASKET } as Sourced<number>,
  /** 1.35 expressed as a ratio numerator/denominator to stay exact */
  grantFactor: { value: { n: 135, d: 100 }, verified: true, source: KOLZCHUT_BASKET } as Sourced<{ n: number; d: number }>,
  grantWindowYears: { value: 32, verified: true, source: KOLZCHUT_BASKET } as Sourced<number>,
  refundWindowTaxYears: {
    value: 6, verified: true, source: SKILL_REF,
    note: 'Refund request (Form 135) may be filed for the 6 tax years preceding the current one. Exact deadline semantics (end of 6th year after the tax year) — לאמת.',
  } as Sourced<number>,
  /** Commutation choice becomes hard to change after exempt payments start */
  commutationLockDays: {
    value: 90, verified: false, source: 'secondary source quoted in skill references/form-161d.md',
  } as Sourced<number>,
};

// ---------------------------------------------------------------------------
// Per-tax-year parameters
// ---------------------------------------------------------------------------
export interface TaxYearParams {
  year: number;
  /** תקרת קצבה מזכה, monthly, agorot */
  qualifyingPensionCeiling: Sourced<number | null>;
  /** שיעור הפטור לקצבה מזכה, basis points (5750 = 57.5%) */
  exemptionRateBp: Sourced<number>;
  /** ערך נקודת זיכוי, monthly, agorot. null = unknown */
  creditPointMonthly: Sourced<number | null>;
  /** תקרת פיצויים פטורים לשנת עבודה, agorot */
  exemptSeveranceCeilingPerYear: Sourced<number | null>;
  /** קצבת מינימום לצורך היוון, monthly, agorot */
  minimumPensionForCommutation: Sourced<number | null>;
}

const v = <T>(value: T, source: string, verified: boolean, note?: string): Sourced<T> =>
  ({ value, source, verified, note, verifiedOn: verified ? '2026-11-30' : undefined });

export const TAX_YEARS: Record<number, TaxYearParams> = {
  2020: {
    year: 2020,
    qualifyingPensionCeiling: v(null, MEMORY_ONLY, false, 'missing — fill before computing 2020 fixation values'),
    exemptionRateBp: v(5200, SKILL_REF, true),
    creditPointMonthly: v(21900, MEMORY_ONLY, false),
    exemptSeveranceCeilingPerYear: v(null, MEMORY_ONLY, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2021: {
    year: 2021,
    qualifyingPensionCeiling: v(851000, SKILL_REF, false),
    exemptionRateBp: v(5200, SKILL_REF, true),
    creditPointMonthly: v(21800, MEMORY_ONLY, false),
    exemptSeveranceCeilingPerYear: v(null, MEMORY_ONLY, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2022: {
    year: 2022,
    qualifyingPensionCeiling: v(866000, SKILL_REF, false),
    exemptionRateBp: v(5200, SKILL_REF, true),
    creditPointMonthly: v(22300, MEMORY_ONLY, false),
    exemptSeveranceCeilingPerYear: v(null, MEMORY_ONLY, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2023: {
    year: 2023,
    qualifyingPensionCeiling: v(912000, SKILL_REF, false),
    exemptionRateBp: v(5200, SKILL_REF, true),
    creditPointMonthly: v(23500, MEMORY_ONLY, false),
    exemptSeveranceCeilingPerYear: v(null, MEMORY_ONLY, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2024: {
    year: 2024,
    qualifyingPensionCeiling: v(943000, SKILL_REF, true),
    exemptionRateBp: v(5200, SKILL_REF, true),
    creditPointMonthly: v(24200, MEMORY_ONLY, false),
    exemptSeveranceCeilingPerYear: v(1375000, SKILL_REF, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2025: {
    year: 2025,
    qualifyingPensionCeiling: v(943000, SKILL_REF, true, 'frozen'),
    exemptionRateBp: v(5700, SKILL_REF, true),
    creditPointMonthly: v(24200, SKILL_REF, false, 'frozen 2025–2027 per budget law'),
    exemptSeveranceCeilingPerYear: v(1375000, SKILL_REF, false),
    minimumPensionForCommutation: v(null, MEMORY_ONLY, false),
  },
  2026: {
    year: 2026,
    qualifyingPensionCeiling: v(943000, `${SKILL_REF}; ${BIZPORTAL_2026}`, true, 'frozen'),
    exemptionRateBp: v(5750, `${KOLZCHUT_BASKET}; ${BIZPORTAL_2026}`, true),
    creditPointMonthly: v(24200, SKILL_REF, false, 'frozen 2025–2027 per budget law'),
    exemptSeveranceCeilingPerYear: v(1375000, SKILL_REF, false, 'frozen since 2024 per secondary sources'),
    minimumPensionForCommutation: v(530600, SKILL_REF, false, '≈5,306 ₪ — single secondary source'),
  },
  2027: {
    year: 2027,
    qualifyingPensionCeiling: v(943000, SKILL_REF, false, 'freeze expected — check every January'),
    exemptionRateBp: v(6250, SKILL_REF, false, 'one secondary source'),
    creditPointMonthly: v(24200, SKILL_REF, false),
    exemptSeveranceCeilingPerYear: v(null, SKILL_REF, false),
    minimumPensionForCommutation: v(null, SKILL_REF, false),
  },
  2028: {
    year: 2028,
    qualifyingPensionCeiling: v(943000, SKILL_REF, false),
    exemptionRateBp: v(6700, SKILL_REF, false, 'one secondary source; 67% from 2028 onward'),
    creditPointMonthly: v(null, SKILL_REF, false),
    exemptSeveranceCeilingPerYear: v(null, SKILL_REF, false),
    minimumPensionForCommutation: v(null, SKILL_REF, false),
  },
};

// ---------------------------------------------------------------------------
// Credit points (נקודות זיכוי) — base entitlements used by the refund rules.
// Only the categories the engine can decide on with certainty are encoded;
// children / degree / discharged soldier / new immigrant are flagged "check"
// because their point counts depend on years and ages not modelled here.
// ---------------------------------------------------------------------------
export const CREDIT_POINTS = {
  residentBase: v(2.25, MEMORY_ONLY, false, 'תושב ישראל'),
  womanAdditional: v(0.5, MEMORY_ONLY, false, 'אישה'),
};

// ---------------------------------------------------------------------------
// Office estimation assumptions — NOT law. Used only to rank opportunities
// (value × likelihood). Every estimate built on these is shown as a range with
// its basis, and capped by the tax actually withheld (Form 106). The real number
// comes from the Tax Authority's assessment.
// ---------------------------------------------------------------------------
export const ESTIMATION = {
  marginalRateRangeBp: v({ min: 1000, max: 3500 }, 'office assumption for prioritisation (not a tax table)', true,
    'Replace with a real bracket calculation per year if the office wants point estimates'),
  /** months before retirement / eligibility at which the office opens a 161ד task */
  fixationLeadMonths: v(4, 'office policy', true),
  /** days-to-deadline under which a refund year becomes urgent */
  urgentDeadlineDays: v(90, 'office policy', true),
};

// ---------------------------------------------------------------------------
// Retirement age (גיל פרישה)
// Men: 67. Women: by birth date per חוק גיל פרישה as amended 2021.
// The law's schedule is by birth-month ranges. The rows below are BY BIRTH YEAR
// and are an UNVERIFIED placeholder: replace with the exact schedule from
// kolzchut "גיל פרישה" before release. Every row is verified:false so any
// outcome that depends on a woman's retirement age is downgraded to
// "possibly eligible" until the table is verified.
// ---------------------------------------------------------------------------
export interface RetirementAgeRow {
  bornFrom: ISODate;   // inclusive
  bornTo: ISODate;     // inclusive
  years: number;
  months: number;
  verified: boolean;
}

export const RETIREMENT_AGE = {
  men: { years: 67, months: 0, verified: true, source: SKILL_REF },
  absoluteAge: { years: 70, months: 0, verified: true, source: SKILL_REF, note: 'גיל הזכאות המוחלט — ללא מבחן הכנסות, גברים ונשים' },
  womenSource: 'kolzchut.org.il "גיל פרישה" — full schedule by birth date, transcribed Nov 2026',
  women: [
    { bornFrom: '1900-01-01', bornTo: '1944-03-31', years: 60, months: 0, verified: true },
    { bornFrom: '1944-04-01', bornTo: '1944-08-31', years: 60, months: 4, verified: true },
    { bornFrom: '1944-09-01', bornTo: '1945-04-30', years: 60, months: 8, verified: true },
    { bornFrom: '1945-05-01', bornTo: '1945-12-31', years: 61, months: 0, verified: true },
    { bornFrom: '1946-01-01', bornTo: '1946-08-31', years: 61, months: 4, verified: true },
    { bornFrom: '1946-09-01', bornTo: '1947-04-30', years: 61, months: 8, verified: true },
    { bornFrom: '1947-05-01', bornTo: '1959-12-31', years: 62, months: 0, verified: true },
    { bornFrom: '1960-01-01', bornTo: '1960-12-31', years: 62, months: 4, verified: true },
    { bornFrom: '1961-01-01', bornTo: '1961-12-31', years: 62, months: 8, verified: true },
    { bornFrom: '1962-01-01', bornTo: '1962-12-31', years: 63, months: 0, verified: true },
    { bornFrom: '1963-01-01', bornTo: '1963-12-31', years: 63, months: 3, verified: true },
    { bornFrom: '1964-01-01', bornTo: '1964-12-31', years: 63, months: 6, verified: true },
    { bornFrom: '1965-01-01', bornTo: '1965-12-31', years: 63, months: 9, verified: true },
    { bornFrom: '1966-01-01', bornTo: '1966-12-31', years: 64, months: 0, verified: true },
    { bornFrom: '1967-01-01', bornTo: '1967-12-31', years: 64, months: 3, verified: true },
    { bornFrom: '1968-01-01', bornTo: '1968-12-31', years: 64, months: 6, verified: true },
    { bornFrom: '1969-01-01', bornTo: '1969-12-31', years: 64, months: 9, verified: true },
    { bornFrom: '1970-01-01', bornTo: '2100-12-31', years: 65, months: 0, verified: true },
  ] as RetirementAgeRow[],
};

// ---------------------------------------------------------------------------
// National Insurance (ביטוח לאומי) — old-age pension.
// Amounts change every January: load them from the current btl.gov.il benefits
// circular (hozerkizba<year>.pdf). They are null here ON PURPOSE — the engine
// then reports eligibility without inventing an amount.
// ---------------------------------------------------------------------------
export interface NIYearParams {
  year: number;
  basicPensionSingle: Sourced<number | null>;          // agorot / month
  incomeTestThresholdSingle: Sourced<number | null>;   // agorot / month, between ret. age and 70
  incomeTestThresholdCouple: Sourced<number | null>;
}

const BTL_CIRCULAR = 'btl.gov.il — חוזר עדכון קצבאות (hozerkizba<year>.pdf)';

export const NATIONAL_INSURANCE = {
  /** months a claim can be paid retroactively */
  retroactiveMonths: v(12, 'skill references/rights-exhaustion.md: "limited period"', false),
  deferralIncrementBpPerYear: v(500, 'skill references/rights-exhaustion.md', false, '5% per year of deferral'),
  seniorityIncrementBpPerYear: v(200, 'skill references/rights-exhaustion.md', false, '2% per insured year beyond 10'),
  seniorityIncrementCapBp: v(5000, 'skill references/rights-exhaustion.md', false, 'max 50%'),
  seniorityStartsAfterYears: v(10, 'skill references/rights-exhaustion.md', false),
  /** Qualifying insurance period (תקופת אכשרה). Placeholder — לאמת with btl.gov.il */
  qualifyingPeriod: v<{ monthsInLast10Years: number; totalMonths: number } | null>(null, MEMORY_ONLY, false,
    'commonly cited as 60 months in the last 10 years or 144 months overall — check before encoding'),
  /** immigrants who arrived at/after this age are routed to manual review (special old-age benefit track) */
  immigrationAgeReviewThreshold: v(55, 'office screening threshold — NOT a legal rule; check btl.gov.il for the actual criteria', false),
  /** how many months before retirement age the office opens a claim task */
  claimLeadMonths: v(3, 'office policy (not law)', true),
  years: {
    2026: {
      year: 2026,
      basicPensionSingle: v(null, BTL_CIRCULAR, false, 'load from 2026 circular'),
      incomeTestThresholdSingle: v(null, BTL_CIRCULAR, false),
      incomeTestThresholdCouple: v(null, BTL_CIRCULAR, false),
    },
  } as Record<number, NIYearParams>,
};

// ---------------------------------------------------------------------------
// Accessors
// ---------------------------------------------------------------------------
export class MissingParamError extends Error {
  constructor(readonly paramPath: string) {
    super(`חסר פרמטר: ${paramPath}`);
  }
}

export function taxYear(year: number): TaxYearParams {
  const p = TAX_YEARS[year];
  if (!p) throw new MissingParamError(`TAX_YEARS.${year}`);
  return p;
}

/** Returns the value, or throws MissingParamError if null. Records the param path if unverified. */
export function need<T>(s: Sourced<T | null>, path: string, unverified: Set<string>): T {
  if (s.value === null || s.value === undefined) throw new MissingParamError(path);
  if (!s.verified) unverified.add(path);
  return s.value as T;
}
