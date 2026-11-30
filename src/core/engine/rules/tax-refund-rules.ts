// Tax-refund rules (החזרי מס) — evaluated per tax year in the 6-year window.
// Each outcome is keyed "<ruleId>:<year>" so every (signal, year) is its own work item.
//
// Honesty rules baked in:
// - A refund estimate is a RANGE, built on an office assumption for the marginal rate,
//   and CAPPED by the tax actually withheld in that year (you can't get back more).
// - Opening a year can also produce tax DUE (e.g. two payers both granting credit
//   points). Such outcomes carry downsideRiskHe and never rank as "high".
// - Unknown ≠ no. A missing Form 106 yields missing_data, not "no refund".

import { CREDIT_POINTS, ESTIMATION, taxYear, MissingParamError } from '../../params/il-pension';
import type { ClientFile, IncomeLine, TaxYearRecord } from '../../model/types';
import { monthlyExemptForYear } from '../fixation';
import { daysBetween, yearOf } from '../dates';
import { monthsInYearFrom } from './derive';
import { outcome, type Action, type Rule, type RuleContext, type RuleOutcome } from './types';

const SRC_135 = { title: 'רשות המסים — בקשה להחזר מס (טופס 135) למי שאינו חייב בהגשת דוח', url: 'https://www.gov.il/he/departments/israel_tax_authority' };
const SRC_KZ = { title: 'כל-זכות — החזר מס', url: 'https://www.kolzchut.org.il' };
const fmt = (a: number) => (a / 100).toLocaleString('he-IL', { maximumFractionDigits: 0 });

const rec = (f: ClientFile, y: number): TaxYearRecord | undefined => f.taxYears.find((t) => t.taxYear === y);
const sum = (ls: IncomeLine[], k: 'gross' | 'taxWithheld') => ls.reduce((s, l) => s + (l[k] ?? 0), 0);
const isPayroll = (l: IncomeLine) => l.sourceType === 'salary' || l.sourceType === 'pension';

/** Years already closed by the office don't need fresh signals. */
const closed = (r?: TaxYearRecord) => !!r && ['filed', 'assessment_received', 'refund_received', 'tax_due', 'expired'].includes(r.review.status);

function filingActions(r: TaxYearRecord | undefined, year: number): Action[] {
  if (r?.annualReturnFiled) return [{ kind: 'form', form: '1301 מתוקן', labelHe: `הוגש דוח שנתי ל-${year} — החזר דרך תיקון הדוח / השגה, לא טופס 135` }];
  return [{ kind: 'online', form: '135', labelHe: `בקשה להחזר מס לשנת ${year} (אזור אישי / מייצג)` }];
}

function range(exemptOrDeductible: number, capWithheld: number, basis: string) {
  const r = ESTIMATION.marginalRateRangeBp.value;
  const min = Math.min(capWithheld, Math.round((exemptOrDeductible * r.min) / 10_000));
  const max = Math.min(capWithheld, Math.round((exemptOrDeductible * r.max) / 10_000));
  return { min, max, basisHe: `${basis}; × שיעור שולי ${r.min / 100}%–${r.max / 100}%; תקרה: המס שנוכה בפועל (${fmt(capWithheld)} ₪)` };
}

/** Runs `fn` for every open year in the window, injecting deadline + urgency. */
function perYear(rule: Rule, ctx: RuleContext, fn: (year: number, r: TaxYearRecord | undefined) => RuleOutcome | null): RuleOutcome[] {
  const out: RuleOutcome[] = [];
  for (const { year, deadline } of ctx.derived.refundWindow) {
    const r = rec(ctx.file, year);
    if (closed(r)) continue;
    const o = fn(year, r);
    if (!o) continue;
    o.taxYear = year;
    o.deadline = deadline;
    o.key = `${rule.id}:${year}`;
    if (daysBetween(ctx.derived.asOf, deadline) <= ESTIMATION.urgentDeadlineDays.value) {
      o.explanationHe = `דחוף: שנת ${year} מתיישנת ב-${deadline}. ` + o.explanationHe;
    }
    out.push(o);
  }
  return out;
}

// ---------------------------------------------------------------------------

export const missingYearDataRule: Rule = {
  id: 'refund.missing_data',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'חסרים נתוני שנת מס',
  reads: ['taxYears'],
  evaluate(ctx) {
    return perYear(this, ctx, (year, r) => {
      if (r && r.dataCompleteness === 'complete') return null;
      return outcome(this, {
        status: 'missing_data', likelihood: 'low',
        explanationHe: r ? `נתוני ${year} חלקיים — לא ניתן לשלול החזר.` : `אין נתונים על ${year}. לא ניתן לבדוק החזר ללא טפסי 106.`,
        missing: [`טפסי 106 מכל המעסיקים ומשלמי הקצבה לשנת ${year}`, 'דוח "מידע על הכנסות" מהאזור האישי ברשות המסים'],
        actions: [{ kind: 'collect_document', labelHe: `בקשת טפסי 106 לשנת ${year}` }],
        sources: [SRC_135],
      });
    });
  },
};

/** Retirement mid-year: monthly withholding assumed 12 months of salary; months without income leave brackets/credit points unused. */
export const retirementYearRule: Rule = {
  id: 'refund.partial_year',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'שנת פרישה / שנה עם חודשי הכנסה חלקיים',
  reads: ['taxYears.incomeLines', 'employments'],
  evaluate(ctx) {
    return perYear(this, ctx, (year, r) => {
      const retiredThisYear = ctx.file.employments.some((e) => e.to && yearOf(e.to) === year);
      const lines = (r?.incomeLines ?? []).filter(isPayroll);
      if (!retiredThisYear && !lines.length) return null;
      const coveredMonths = lines.length ? Math.min(12, lines.reduce((s, l) => s + l.months, 0)) : null;
      const fullYearCovered = coveredMonths !== null && coveredMonths >= 12;
      // Income all year and no retirement event → no signal
      if (!retiredThisYear && fullYearCovered) return null;
      const withheld = sum(lines, 'taxWithheld');
      return outcome(this, {
        // salary→pension switch covering all 12 months is a weaker signal than real gap months
        status: r && !fullYearCovered ? 'eligible' : 'possibly_eligible',
        likelihood: fullYearCovered ? 'low' : withheld > 0 ? 'high' : 'medium',
        explanationHe: `ב-${year} ${retiredThisYear ? 'הלקוח פרש באמצע השנה' : 'הייתה הכנסה בחלק מהחודשים בלבד'}` +
          (coveredMonths !== null ? ` (כ-${coveredMonths} חודשי הכנסה)` : '') +
          '. הניכוי החודשי לא ניצל מדרגות מס ונקודות זיכוי של החודשים ללא הכנסה.',
        estimatedValue: null, // needs a full-year tax computation; the assessment gives the number
        missing: r ? [] : [`טפסי 106 לשנת ${year}`],
        actions: filingActions(r, year), documents: [`טפסי 106 לשנת ${year}`, 'אישור ניכוי מס במקור על מענקים (161)'],
        sources: [SRC_135, SRC_KZ],
      });
    });
  },
};

/** Several payers without tax coordination. Usually over-withholding (second payer at max rate) — but can be the reverse. */
export const multiplePayersRule: Rule = {
  id: 'refund.multiple_payers',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'כמה משלמים ללא תיאום מס',
  reads: ['taxYears.incomeLines', 'taxYears.taxCoordinationDone'],
  evaluate(ctx) {
    return perYear(this, ctx, (year, r) => {
      const lines = (r?.incomeLines ?? []).filter(isPayroll);
      if (lines.length < 2 || r?.taxCoordinationDone === true) return null;
      const payersGrantingPoints = lines.filter((l) => (l.creditPointsApplied ?? 0) > 0).length;
      const doubleBenefit = payersGrantingPoints > 1;
      const unknownCoord = r?.taxCoordinationDone === null;
      return outcome(this, {
        status: doubleBenefit ? 'possibly_eligible' : 'eligible',
        likelihood: doubleBenefit ? 'low' : unknownCoord ? 'medium' : 'high',
        explanationHe: `ב-${year} היו ${lines.length} משלמים (${lines.map((l) => l.payerName).join(', ')}) ` +
          (unknownCoord ? 'ולא ידוע אם בוצע תיאום מס. ' : 'ללא תיאום מס. ') +
          (doubleBenefit ? 'יותר ממשלם אחד העניק נקודות זיכוי — ייתכן תת-ניכוי.' : 'משלם משני מנכה בדרך כלל בשיעור מרבי — סביר מס עודף.'),
        downsideRiskHe: doubleBenefit ? 'פתיחת השנה עלולה להוביל לחוב מס. יש לחשב לפני הגשה.' : undefined,
        missing: unknownCoord ? ['האם בוצע תיאום מס (טופס 116) בשנה זו'] : [],
        actions: [...filingActions(r, year), { kind: 'online', form: '116', labelHe: 'תיאום מס לשנה השוטפת, כדי שהבעיה לא תחזור' }],
        documents: lines.map((l) => `טופס 106 — ${l.payerName}`),
        sources: [SRC_135],
      });
    });
  },
};

/** Credit points: base entitlement (resident + woman) vs. what payers applied. Other categories → ask. */
export const creditPointsRule: Rule = {
  id: 'refund.credit_points',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'נקודות זיכוי שלא נוצלו',
  reads: ['client.sex', 'client.isIsraeliResident', 'creditPointFacts', 'taxYears.incomeLines.creditPointsApplied'],
  evaluate(ctx) {
    const c = ctx.file.client;
    const facts = ctx.file.creditPointFacts;
    const unverified = new Set<string>();
    if (!CREDIT_POINTS.residentBase.verified) unverified.add('CREDIT_POINTS.residentBase');
    if (c.sex === 'female' && !CREDIT_POINTS.womanAdditional.verified) unverified.add('CREDIT_POINTS.womanAdditional');
    const entitledBase = (c.isIsraeliResident ? CREDIT_POINTS.residentBase.value : 0) + (c.sex === 'female' ? CREDIT_POINTS.womanAdditional.value : 0);
    const unknownCategories: string[] = [];
    if (!facts || facts.academicDegree === undefined) unknownCategories.push('תואר אקדמי ומועד סיומו');
    if (!facts || facts.dischargedSoldier === undefined) unknownCategories.push('חייל משוחרר — מועד שחרור');
    if (c.immigrationDate) unknownCategories.push('נקודות עולה — לפי מועד העלייה');
    if (!facts || facts.supportsDisabledRelative === undefined) unknownCategories.push('בן משפחה עם נכות / ילד נטול יכולת');

    return perYear(this, ctx, (year, r) => {
      const lines = (r?.incomeLines ?? []).filter(isPayroll);
      if (!lines.length) return null;
      if (lines.some((l) => l.creditPointsApplied === undefined)) {
        return outcome(this, { status: 'missing_data', likelihood: 'low', explanationHe: `לא הוזנו נקודות הזיכוי שנוצלו ב-${year}.`, missing: ['נקודות זיכוי מטופסי 106'] });
      }
      const applied = lines.reduce((s, l) => s + (l.creditPointsApplied ?? 0), 0);
      const gap = Math.round((entitledBase - applied) * 100) / 100;
      const withheld = sum(lines, 'taxWithheld');
      if (gap <= 0 && !unknownCategories.length) return null;

      let estimatedValue: RuleOutcome['estimatedValue'] = null;
      const missing = [...unknownCategories];
      if (gap > 0) {
        const pv = taxYear(year).creditPointMonthly;
        if (pv.value === null) missing.push(`ערך נקודת זיכוי ${year} (פרמטר חסר)`);
        else {
          if (!pv.verified) unverified.add(`TAX_YEARS.${year}.creditPointMonthly`);
          const v = Math.min(withheld, Math.round(gap * pv.value * 12));
          estimatedValue = { min: v, max: v, basisHe: `${gap} נק' × ${fmt(pv.value)} ₪ × 12, תקרה: המס שנוכה (${fmt(withheld)} ₪)` };
        }
      }
      return outcome(this, {
        status: gap > 0 ? 'eligible' : 'possibly_eligible',
        likelihood: gap > 0 && withheld > 0 ? 'high' : 'low',
        explanationHe: gap > 0
          ? `ב-${year} נוצלו ${applied} נקודות; זכאות בסיסית ${entitledBase}. פער ${gap} נקודות.`
          : `נקודות הבסיס נוצלו ב-${year}; יש לברר קטגוריות נוספות.`,
        estimatedValue, missing,
        actions: filingActions(r, year), documents: ['אישורים לנקודות הנוספות (תעודת תואר, תעודת שחרור, תעודת עולה)'],
        sources: [SRC_KZ], unverifiedParams: [...unverified],
      });
    });
  },
};

/** Qualifying pension taxed without the 9א exemption in years after the eligibility date (late or no 161ד). */
export const late161dRule: Rule = {
  id: 'refund.late_161d',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'מס עודף על קצבה מזכה לפני קיבוע זכויות',
  reads: ['fixationCase', 'pensionPayers', 'taxYears.incomeLines.exemption9AApplied'],
  evaluate(ctx) {
    const d = ctx.derived;
    const b = d.baselineFixation;
    if (!d.eligibilityDate || d.computedFixationStatus === 'out_of_scope' || d.computedFixationStatus === 'not_applicable') return [];
    // If a fixation was selected, use its share; else the "all to pension" baseline.
    const share = b?.pensionShare;

    return perYear(this, ctx, (year, r) => {
      const months = monthsInYearFrom(year, d.eligibilityDate!);
      if (months === 0) return null;
      const pensionLines = (r?.incomeLines ?? []).filter((l) => l.sourceType === 'pension' && (!l.pensionPayerId || ctx.file.pensionPayers.find((p) => p.id === l.pensionPayerId)?.isQualifyingPension));
      if (r && !pensionLines.length) return null;
      const applied = pensionLines.reduce((s, l) => s + (l.exemption9AApplied ?? 0), 0);
      const pensionGross = sum(pensionLines, 'gross');
      const withheld = sum(pensionLines, 'taxWithheld');
      const missing: string[] = r ? [] : [`טופס 106 ממשלם הקצבה לשנת ${year}`];
      const unverified: string[] = [];

      let expectedExempt: number | null = null;
      if (share) {
        try {
          const m = monthlyExemptForYear(share, year);
          unverified.push(...m.unverifiedParams);
          expectedExempt = m.possible * months;
          if (r) expectedExempt = Math.min(expectedExempt, pensionGross);
        } catch (e) {
          if (e instanceof MissingParamError) missing.push(e.message); else throw e;
        }
      }
      if (expectedExempt !== null && applied >= expectedExempt * 0.95) return null; // exemption applied (5% tolerance: monthly rounding, partial months)
      const gapExempt = expectedExempt === null ? null : Math.max(0, expectedExempt - applied);

      return outcome(this, {
        status: r ? 'eligible' : 'possibly_eligible',
        likelihood: r && withheld > 0 ? 'high' : 'medium',
        explanationHe: `מיום הזכאות (${d.eligibilityDate}) שולמה ב-${year} קצבה מזכה במשך כ-${months} חודשים, ` +
          `ופטור 9א ${applied > 0 ? `יושם חלקית (${fmt(applied)} ₪)` : 'לא יושם'}. לאחר הגשת 161ד ניתן לבקש החזר על השנה.`,
        estimatedValue: gapExempt !== null && r ? range(gapExempt, withheld, `פטור שלא יושם ≈ ${fmt(gapExempt)} ₪ (לפי חלוקת "הכל לקצבה")`) : null,
        missing,
        actions: [{ kind: 'internal', form: '161ד', labelHe: 'תנאי מוקדם: הגשת 161ד (ראו fix.status)' }, ...filingActions(r, year)],
        documents: [`טופס 106 ממשלם הקצבה ${year}`, 'אישור פקיד השומה על הקיבוע'],
        sources: [SRC_135], unverifiedParams: unverified,
      });
    });
  },
};

/** Taxable severance grant: spreading (ס' 8(ג)) or using the 161ד basket. */
export const taxableGrantRule: Rule = {
  id: 'refund.taxable_grant',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'מענק פרישה חייב — פריסה / ייחוס לסל',
  reads: ['grants'],
  evaluate(ctx) {
    return perYear(this, ctx, (year) => {
      const gs = ctx.file.grants.filter((g) => yearOf(g.paidOn) === year && g.taxableAmount > 0 && !g.spreading?.requested);
      if (!gs.length) return null;
      const total = gs.reduce((s, g) => s + g.taxableAmount, 0);
      return outcome(this, {
        status: 'possibly_eligible', likelihood: 'medium',
        explanationHe: `ב-${year} שולם מענק חייב (${fmt(total)} ₪) ללא בקשת פריסה. פריסה עד 6 שנים (קדימה/אחורה) או ייחוס יתרת סל ב-161ד עשויים להקטין את המס — יש להשוות תרחישים.`,
        actions: [{ kind: 'internal', labelHe: 'השוואת תרחישים: פריסה קדימה / אחורה / ייחוס לסל' }, { kind: 'form', labelHe: 'בקשת פריסה לפקיד השומה (לאמת מועדים)' }],
        documents: gs.map((g) => `טופס 161 — מענק ${g.paidOn}`),
        unverifiedParams: ['grantSpreadingDeadlines'],
        sources: [SRC_KZ],
      });
    });
  },
};

/** Personal deposits not through payroll (§45א / §47) and donations (§46). */
export const deductionsRule: Rule = {
  id: 'refund.deposits_donations',
  version: 1,
  domain: 'tax_refund',
  titleHe: 'הפקדות עצמאיות ותרומות',
  reads: ['taxYears.personalDepositsNotOnPayslip', 'taxYears.donationsWithReceipts'],
  evaluate(ctx) {
    return perYear(this, ctx, (year, r) => {
      if (!r) return null; // covered by refund.missing_data
      const dep = r.personalDepositsNotOnPayslip;
      const don = r.donationsWithReceipts;
      if (dep === undefined && don === undefined) return null;
      const hasDep = !!dep && ((dep.pension ?? 0) + (dep.lifeInsurance ?? 0)) > 0;
      const hasDon = !!don && don > 0;
      if (dep === null || don === null) {
        return outcome(this, { status: 'missing_data', likelihood: 'low', explanationHe: `לא נשאל הלקוח על הפקדות עצמאיות / תרומות ב-${year}.`, missing: ['אישור שנתי על הפקדות (מס הכנסה)', 'קבלות תרומה לפי ס\' 46'] });
      }
      if (!hasDep && !hasDon) return null;
      return outcome(this, {
        status: 'possibly_eligible', likelihood: 'medium',
        explanationHe: `ב-${year}: ${hasDep ? 'הפקדות עצמאיות לפנסיה/ביטוח חיים' : ''}${hasDep && hasDon ? ' ו' : ''}${hasDon ? 'תרומות מוכרות' : ''} — ייתכן זיכוי/ניכוי שלא נוצל (ס' 45א/47/46).`,
        estimatedValue: null, // rates/ceilings not in the parameters file — do not guess
        actions: filingActions(r, year),
        documents: ['אישור שנתי למס הכנסה מהקופה / חברת הביטוח', 'קבלות תרומה'],
        unverifiedParams: ['deductionRatesAndCeilings_45A_47_46'],
        sources: [SRC_KZ],
      });
    });
  },
};

export const TAX_REFUND_RULES: Rule[] = [
  missingYearDataRule,
  retirementYearRule,
  multiplePayersRule,
  creditPointsRule,
  late161dRule,
  taxableGrantRule,
  deductionsRule,
];
