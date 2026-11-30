// 161ד rules: status, unused exemption, commutation lock window, out-of-scope flags.

import { LAW_CONSTANTS, ESTIMATION } from '../../params/il-pension';
import { addDays, addYM } from '../dates';
import { outcome, type Rule, type RuleOutcome } from './types';

const SRC_161D = { title: 'רשות המסים — טופס 161ד ומדריך המילוי', url: 'https://www.gov.il/he/departments/israel_tax_authority' };
const SRC_KZ = { title: 'כל-זכות — סל הפטור ממס לפורשים', url: 'https://www.kolzchut.org.il' };
const fmt = (a: number) => (a / 100).toLocaleString('he-IL', { maximumFractionDigits: 0 });

export const fixationStatusRule: Rule = {
  id: 'fix.status',
  version: 1,
  domain: 'fixation_161d',
  titleHe: 'סטטוס קיבוע זכויות (161ד)',
  reads: ['pensionPayers', 'grants', 'commutations', 'fixationCase', 'client.birthDate', 'client.sex'],
  evaluate({ derived: d }) {
    const unverified = d.retirementDateVerified ? [] : ['RETIREMENT_AGE.women'];
    const b = d.baselineFixation;
    const docs = ['טפסי 161 לכל מענק ב-32 השנים שלפני יום הזכאות', 'אישור משלם הקצבה (סכום ותאריך תחילה)', 'צילום ת"ז', 'ייפוי כוח למייצג'];
    const trace = b?.trace;

    switch (d.computedFixationStatus) {
      case 'not_applicable':
        return [outcome(this, { status: 'not_eligible', likelihood: 'high', explanationHe: 'אין קצבה מזכה רשומה — קיבוע זכויות אינו רלוונטי כרגע. אם צפויה קצבה, הוסיפו את המשלם.' })];

      case 'out_of_scope':
        return [outcome(this, {
          status: 'out_of_scope', likelihood: 'low',
          explanationHe: 'קיימת קצבה שאינה מסווגת (חו"ל / שארים / לא ידוע) או פטור נכות לפי ס\' 9(5). כללים אחרים חלים — נדרשת בדיקה מקצועית ידנית לפני 161ד.',
          actions: [{ kind: 'internal', labelHe: 'סיווג הקצבאות ובדיקת התאמה לפטור לפי 9א / 9(5)' }],
          sources: [SRC_161D],
        })];

      case 'not_yet_eligible': {
        const lead = ESTIMATION.fixationLeadMonths.value;
        const openFrom = addYM(d.eligibilityDate!, 0, -lead);
        return [outcome(this, {
          status: d.asOf >= openFrom ? 'eligible' : 'info',
          likelihood: 'high',
          explanationHe: `יום הזכאות הצפוי ${d.eligibilityDate} (${d.eligibilityBasis === 'retirement_age' ? 'גיל פרישה' : 'תחילת קצבה'}). ` +
            'יש להכין תרחישי הקצאה ולהגיש סמוך לתחילת הקצבה — עד ההגשה המשלם מנכה מס ללא פטור.',
          deadline: d.eligibilityDate!,
          actions: [{ kind: 'internal', labelHe: 'פתיחת תרחישים (הכל לקצבה / חלק להיוון)' }, { kind: 'collect_document', labelHe: 'איסוף טפסי 161' }],
          documents: docs, sources: [SRC_161D, SRC_KZ], unverifiedParams: unverified, trace,
        })];
      }

      case 'eligible_not_filed': {
        // Value = FORWARD saving for the next 12 months. Past years are estimated per
        // tax year by refund.late_161d, so the two never double-count.
        const monthly = b?.monthlyExempt ?? 0;
        const r = ESTIMATION.marginalRateRangeBp.value;
        const exemptNext12 = monthly * 12;
        return [outcome(this, {
          status: 'eligible', likelihood: 'high',
          explanationHe: `עבר יום הזכאות (${d.eligibilityDate}) ולא הוגש 161ד. ` +
            (b ? `בהקצאת "הכל לקצבה" הפטור החודשי ≈ ${fmt(monthly)} ₪. ` : `לא ניתן לחשב סל: ${d.baselineFixationError ?? 'חסרים נתונים'}. `) +
            'כל חודש ללא קיבוע = מס עודף שנוכה; ניתן לבקש החזר לשנים שחלפו (ראו החזרי מס).',
          estimatedValue: b ? {
            min: Math.round((exemptNext12 * r.min) / 10_000),
            max: Math.round((exemptNext12 * r.max) / 10_000),
            basisHe: `חיסכון ל-12 החודשים הבאים: פטור חודשי × 12 × שיעור מס שולי ${r.min / 100}%–${r.max / 100}% (הערכה לתעדוף בלבד)`,
          } : null,
          missing: b ? [] : ['נתוני מענקים / פרמטרים לשנת הזכאות'],
          actions: [
            { kind: 'internal', labelHe: 'בניית תרחישים והשוואת חלופות (ערך לאורך חיים)' },
            { kind: 'internal', labelHe: 'אישור והחתמה ע"י בעל רישיון' },
            { kind: 'online', form: '161ד', labelHe: 'הגשה באזור האישי / מערכת המייצגים' },
          ],
          documents: docs, sources: [SRC_161D, SRC_KZ],
          unverifiedParams: [...unverified, ...(b?.unverifiedParams ?? [])], trace,
        })];
      }

      case 'amendment_needed':
        return [outcome(this, {
          status: 'possibly_eligible', likelihood: 'medium',
          explanationHe: 'לאחר הגשת 161ד נוספו מענק / משלם קצבה / היוון. ייתכן שנדרש תיקון קיבוע — אין לבצע אוטומטית; בדיקה מקצועית.',
          actions: [{ kind: 'internal', labelHe: 'בדיקת הצורך בתיקון 161ד' }],
          sources: [SRC_161D],
        })];

      default: // scenarios_in_progress | awaiting_signoff | filed | approved
        return [outcome(this, {
          status: 'info', likelihood: 'high',
          explanationHe: `סטטוס 161ד: ${d.computedFixationStatus}.` +
            (d.computedFixationStatus === 'filed' ? ' יש לעקוב אחר קבלת אישור פקיד השומה ויישומו בתלוש הקצבה.' : ''),
          actions: d.computedFixationStatus === 'approved'
            ? [{ kind: 'internal', labelHe: 'לוודא שהמשלם מיישם את הפטור; בכל ינואר — לעדכן לפי שיעור הפטור החדש' }]
            : [],
        })];
    }
  },
};

/** Example 5 in calculation-rules.md: pension below the possible exemption → basket wasted monthly. */
export const unusedExemptionRule: Rule = {
  id: 'fix.unused_exemption',
  version: 1,
  domain: 'fixation_161d',
  titleHe: 'פטור חודשי לא מנוצל — שקילת היוון',
  reads: ['pensionPayers', 'fixationCase'],
  evaluate({ file, derived: d }) {
    const b = d.baselineFixation;
    const s = d.computedFixationStatus;
    if (!b || b.unusedMonthlyExemption <= 0) return [];
    if (s === 'approved' || s === 'not_applicable' || s === 'out_of_scope') return [];
    const keepForPension = d.totalQualifyingMonthlyPension * LAW_CONSTANTS.basketMultiplier.value;
    const toCommutation = Math.max(0, b.remainingForPension - keepForPension);
    const fc = file.fixationCase;
    return [outcome(this, {
      status: 'eligible', likelihood: 'high',
      explanationHe: `הקצבה (${fmt(d.totalQualifyingMonthlyPension)} ₪) נמוכה מהפטור האפשרי (${fmt(b.possibleMonthlyExempt)} ₪): ` +
        `${fmt(b.unusedMonthlyExemption)} ₪ פטור בחודש הולכים לאיבוד. חלופה: להשאיר לקצבה ${fmt(keepForPension)} ₪ ולהקצות ` +
        `כ-${fmt(toCommutation)} ₪ להיוון פטור — בכפוף לכלל קצבת המינימום ולתקנון הקופה.`,
      irreversibleAfter: fc?.firstExemptPaymentDate ? addDays(fc.firstExemptPaymentDate, LAW_CONSTANTS.commutationLockDays.value) : undefined,
      actions: [{ kind: 'internal', labelHe: 'תרחיש השוואה: הכל לקצבה מול היוון חלקי' }, { kind: 'call_client', labelHe: 'בירור מול הקופה: אפשרות היוון וקצבת מינימום' }],
      unverifiedParams: [...b.unverifiedParams, ...(LAW_CONSTANTS.commutationLockDays.verified ? [] : ['LAW_CONSTANTS.commutationLockDays'])],
      sources: [SRC_161D],
    })];
  },
};

/** After the first exempt payment there is a short window to change the commutation choice. */
export const commutationLockRule: Rule = {
  id: 'fix.commutation_lock',
  version: 1,
  domain: 'fixation_161d',
  titleHe: 'חלון אחרון לשינוי בחירת ההיוון',
  reads: ['fixationCase.firstExemptPaymentDate'],
  evaluate({ file, derived: d }) {
    const first = file.fixationCase?.firstExemptPaymentDate;
    if (!first) return [];
    const lockAt = addDays(first, LAW_CONSTANTS.commutationLockDays.value);
    if (d.asOf > lockAt) return [];
    return [outcome(this, {
      status: 'info', likelihood: 'high',
      explanationHe: `הבחירה בין היוון לקצבה פטורה קשה לשינוי לאחר ${lockAt}. אם הלקוח שוקל שינוי — לפעול עכשיו.`,
      irreversibleAfter: lockAt, deadline: lockAt,
      unverifiedParams: LAW_CONSTANTS.commutationLockDays.verified ? [] : ['LAW_CONSTANTS.commutationLockDays'],
    })];
  },
};

export const FIXATION_RULES: Rule[] = [fixationStatusRule, unusedExemptionRule, commutationLockRule];
export type { RuleOutcome };
