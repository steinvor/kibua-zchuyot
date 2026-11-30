// Form 161ד calculation (קיבוע זכויות, ס' 9א). Pure: no I/O, no UI, no storage.
// Ported from the skill's assets/calc-engine.js to TypeScript with exact arithmetic.
// Returns the result AND a Hebrew step-by-step trace (drives the UI and the PDF report).

import { LAW_CONSTANTS, PARAMS_VERSION, taxYear, need, type ISODate } from '../params/il-pension';
import { Frac, bp, type Agorot } from './money';
import { addYM, yearOf } from './dates';

export const FIXATION_ENGINE_VERSION = 'fixation-1.0.0';

export interface TraceStep {
  label: string;        // Hebrew
  formula: string;
  result: string;       // already formatted for display
  unverified?: string[];
}

export interface FixationGrantInput {
  id: string;
  exemptAmount: Agorot;
  paidOn: ISODate;
  yearsOfService: number;
  yearsInWindow?: number;
  cpiAtPayment?: number;
  treatment: 'exempt' | 'taxable' | 'continuity_severance' | 'continuity_pension';
}

export interface FixationInput {
  eligibilityDate: ISODate;
  cpiAtEligibility?: number;
  grants: FixationGrantInput[];
  pastExemptCommutations: { id: string; amount: Agorot; date: ISODate }[];
  allocation: { commutationNow: Agorot; toTaxableGrants: Agorot };
  monthlyPension?: Agorot;           // total qualifying pension, all payers
}

export interface FixationResult {
  eligibilityYear: number;
  fullBasket: Agorot;
  grantsDeduction: Agorot;
  commutationsDeduction: Agorot;
  remainingBasket: Agorot;
  commutationNow: Agorot;
  toTaxableGrants: Agorot;
  remainingForPension: Agorot;
  /** THE fixed number: remainingForPension ÷ fullBasket, exact. Store this, not just shekels. */
  pensionShare: { n: string; d: string };
  pensionShareDisplay: number;
  possibleMonthlyExempt: Agorot;
  monthlyExempt: Agorot | null;      // null when pension unknown
  monthlyTaxable: Agorot | null;
  unusedMonthlyExemption: Agorot;    // > 0 → basket partly wasted every month
  warnings: string[];
  unverifiedParams: string[];
  trace: TraceStep[];
  paramsVersion: string;
  engineVersion: string;
}

const fmt = (a: number) => (a / 100).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtF = (f: Frac) => fmt(f.round());

export function fullBasket(year: number, unverified: Set<string>): Frac {
  const p = taxYear(year);
  const ceiling = need(p.qualifyingPensionCeiling, `TAX_YEARS.${year}.qualifyingPensionCeiling`, unverified);
  const rate = need(p.exemptionRateBp, `TAX_YEARS.${year}.exemptionRateBp`, unverified);
  return Frac.int(ceiling).mul(bp(rate)).mul(Frac.int(LAW_CONSTANTS.basketMultiplier.value));
}

export function calculateFixation(input: FixationInput): FixationResult {
  const unverified = new Set<string>();
  const warnings: string[] = [];
  const trace: TraceStep[] = [];
  const year = yearOf(input.eligibilityDate);
  const p = taxYear(year);
  const ceiling = need(p.qualifyingPensionCeiling, `TAX_YEARS.${year}.qualifyingPensionCeiling`, unverified);
  const rateBp = need(p.exemptionRateBp, `TAX_YEARS.${year}.exemptionRateBp`, unverified);
  const M = LAW_CONSTANTS.basketMultiplier.value;
  const G = LAW_CONSTANTS.grantFactor.value;
  const W = LAW_CONSTANTS.grantWindowYears.value;

  // 1. Full basket — parameters of the eligibility year
  const basket = fullBasket(year, unverified);
  trace.push({
    label: `סל פטור מלא (שנת הזכאות ${year})`,
    formula: `${fmt(ceiling)} × ${rateBp / 100}% × ${M}`,
    result: fmtF(basket),
  });

  // 2. Past exempt grants within 32 years, indexed, ×1.35, pro-rated
  const windowStart = addYM(input.eligibilityDate, -W);
  let grantsDed = Frac.ZERO;
  for (const g of input.grants) {
    if (g.treatment !== 'exempt') {
      if (g.treatment.startsWith('continuity')) {
        trace.push({ label: `מענק ${g.id} — רצף (לא מופחת)`, formula: 'מענק ברצף אינו מענק פטור', result: '0' });
      }
      continue;
    }
    if (g.paidOn < windowStart) {
      trace.push({ label: `מענק ${g.id} — מחוץ לחלון ${W} השנים`, formula: `שולם ב-${g.paidOn} < ${windowStart}`, result: '0' });
      continue;
    }
    if (g.paidOn > input.eligibilityDate) {
      warnings.push(`מענק ${g.id} שולם אחרי יום הזכאות — נכלל בחישוב; יש לבדוק אם נדרש תיקון קיבוע (לאמת)`);
    }

    let indexed = Frac.int(g.exemptAmount);
    let indexNote = 'ללא הצמדה';
    if (g.cpiAtPayment && input.cpiAtEligibility) {
      indexed = indexed.mul(Frac.dec(input.cpiAtEligibility)).div(Frac.dec(g.cpiAtPayment));
      indexNote = `× ${input.cpiAtEligibility}/${g.cpiAtPayment}`;
      unverified.add('grantIndexationMethod');
    } else {
      warnings.push(`מענק ${g.id}: חסר מדד — הסכום לא הוצמד ליום הזכאות; ההפחתה עשויה להיות נמוכה מהנכון`);
    }

    const total = Frac.dec(g.yearsOfService);
    const inWin = g.yearsInWindow !== undefined ? Frac.dec(g.yearsInWindow) : total.min(Frac.int(W));
    const ratio = total.isZero() ? Frac.ONE : inWin.div(total).min(Frac.ONE);
    const d = indexed.mul(Frac.ratio(G.n, G.d)).mul(ratio);
    grantsDed = grantsDed.add(d);
    trace.push({
      label: `הפחתת מענק פטור ${g.id} (${g.paidOn})`,
      formula: `${fmt(g.exemptAmount)} ${indexNote} × ${G.n / G.d} × ${inWin.toNumber()}/${total.toNumber()}`,
      result: fmtF(d),
    });
  }

  // 3. Past exempt commutations — face value, no 1.35
  const commDed = input.pastExemptCommutations.reduce((s, c) => s.add(Frac.int(c.amount)), Frac.ZERO);
  if (!commDed.isZero()) {
    trace.push({ label: 'הפחתת היוונים פטורים קודמים', formula: 'סכום נומינלי, ללא מקדם', result: fmtF(commDed) });
  }

  // 4. Remaining basket, never negative
  let remaining = basket.sub(grantsDed).sub(commDed);
  if (remaining.cmp(Frac.ZERO) < 0) {
    remaining = Frac.ZERO;
    warnings.push('ההפחתות עולות על הסל — יתרת הסל 0. אין חוב ואין פתיחה מחדש של מענקי עבר.');
  }
  trace.push({ label: 'יתרת סל', formula: 'סל − מענקים − היוונים (לא פחות מ-0)', result: fmtF(remaining) });

  // 5. Allocation (the choice on the form)
  let comm = Frac.int(input.allocation.commutationNow);
  let toGrants = Frac.int(input.allocation.toTaxableGrants);
  if (comm.add(toGrants).cmp(remaining) > 0) {
    warnings.push('ההקצאה שנבחרה גבוהה מיתרת הסל — קוצצה ליתרה');
    comm = comm.min(remaining);
    toGrants = toGrants.min(remaining.sub(comm));
  }
  if (!comm.isZero()) {
    trace.push({ label: 'הקצאה להיוון פטור', formula: 'בחירת המבקש', result: fmtF(comm) });
    const minP = p.minimumPensionForCommutation;
    if (minP.value === null) warnings.push('קצבת המינימום לצורך היוון אינה בטבלת הפרמטרים — יש לבדוק מול הקופה');
    else if (input.monthlyPension !== undefined && input.monthlyPension < minP.value) {
      warnings.push(`הקצבה (${fmt(input.monthlyPension)} ₪) נמוכה מקצבת המינימום לצורך היוון (${fmt(minP.value)} ₪) — ייתכן שההיוון אינו אפשרי`);
      if (!minP.verified) unverified.add(`TAX_YEARS.${year}.minimumPensionForCommutation`);
    }
    warnings.push('בחירת ההיוון קשה לשינוי לאחר תחילת תשלום הקצבה הפטורה (כ-90 יום, לאמת)');
  }
  if (!toGrants.isZero()) {
    trace.push({ label: 'הקצאה לפטור מענק חייב', formula: 'בחירת המבקש', result: fmtF(toGrants) });
    warnings.push('מנגנון ייחוס יתרת הסל למענק חייב — לאמת מול מדריך טופס 161ד העדכני');
    unverified.add('allocationToTaxableGrants');
  }

  const forPension = remaining.sub(comm).sub(toGrants);
  const share = basket.isZero() ? Frac.ZERO : forPension.div(basket);
  trace.push({ label: 'שיעור יחסי לקצבה (הערך ה"מקובע")', formula: `${fmtF(forPension)} ÷ ${fmtF(basket)}`, result: share.toNumber().toFixed(5) });

  // 6. Monthly exemption in the eligibility year (= forPension ÷ 180)
  const possible = Frac.int(ceiling).mul(bp(rateBp)).mul(share);
  let monthlyExempt: Agorot | null = null;
  let monthlyTaxable: Agorot | null = null;
  let unused = 0;
  if (input.monthlyPension !== undefined) {
    const pension = Frac.int(input.monthlyPension);
    const ex = pension.min(possible);
    monthlyExempt = ex.round();
    monthlyTaxable = input.monthlyPension - monthlyExempt;
    unused = possible.sub(ex).round();
    if (unused > 0) {
      warnings.push(`הקצבה נמוכה מהפטור האפשרי — ${fmt(unused)} ₪ פטור בחודש לא מנוצלים; שקלו להקצות חלק מהסל להיוון`);
    }
  }
  trace.push({
    label: 'פטור חודשי',
    formula: `min(קצבה, ${fmt(ceiling)} × ${rateBp / 100}% × שיעור יחסי)`,
    result: monthlyExempt === null ? `${fmtF(possible)} (פוטנציאלי)` : fmt(monthlyExempt),
  });

  if (unverified.size) {
    trace.forEach((t) => (t.unverified = [...unverified]));
  }

  return {
    eligibilityYear: year,
    fullBasket: basket.round(),
    grantsDeduction: grantsDed.round(),
    commutationsDeduction: commDed.round(),
    remainingBasket: remaining.round(),
    commutationNow: comm.round(),
    toTaxableGrants: toGrants.round(),
    remainingForPension: forPension.round(),
    pensionShare: share.toJSON(),
    pensionShareDisplay: share.toNumber(),
    possibleMonthlyExempt: possible.round(),
    monthlyExempt,
    monthlyTaxable,
    unusedMonthlyExemption: unused,
    warnings,
    unverifiedParams: [...unverified],
    trace,
    paramsVersion: PARAMS_VERSION,
    engineVersion: FIXATION_ENGINE_VERSION,
  };
}

/**
 * Monthly exemption in any later tax year: the SHARE is fixed, the shekel amount
 * follows that year's ceiling and rate (e.g. 57.5% → 62.5% → 67%).
 * לאמת against the Tax Authority's explanation of how 2027–2028 increases apply.
 */
export function monthlyExemptForYear(
  share: { n: string; d: string },
  year: number,
  monthlyPension?: Agorot,
): { exempt: Agorot; possible: Agorot; unverifiedParams: string[] } {
  const unverified = new Set<string>();
  const p = taxYear(year);
  const ceiling = need(p.qualifyingPensionCeiling, `TAX_YEARS.${year}.qualifyingPensionCeiling`, unverified);
  const rate = need(p.exemptionRateBp, `TAX_YEARS.${year}.exemptionRateBp`, unverified);
  const possible = Frac.int(ceiling).mul(bp(rate)).mul(Frac.fromJSON(share));
  const exempt = monthlyPension === undefined ? possible : possible.min(Frac.int(monthlyPension));
  return { exempt: exempt.round(), possible: possible.round(), unverifiedParams: [...unverified] };
}
