// National Insurance (ביטוח לאומי) old-age pension rules.
// Amounts come from the yearly btl.gov.il circular (params); while they are null the
// rules still decide eligibility and next actions, and leave estimatedValue = null.

import { NATIONAL_INSURANCE } from '../../params/il-pension';
import { addYM, monthsBetween, yearOf } from '../dates';
import { outcome, type Rule, type RuleOutcome } from './types';

const SRC_BTL = { title: 'ביטוח לאומי — קצבת אזרח ותיק (זקנה)', url: 'https://www.btl.gov.il' };
const SRC_KZ = { title: 'כל-זכות — קצבת אזרח ותיק', url: 'https://www.kolzchut.org.il' };
const NI = NATIONAL_INSURANCE;
const flag = (ok: boolean, path: string) => (ok ? [] : [path]);

export const oldAgePensionRule: Rule = {
  id: 'ni.old_age',
  version: 1,
  domain: 'national_insurance',
  titleHe: 'קצבת אזרח ותיק (זקנה)',
  reads: ['client.birthDate', 'client.sex', 'client.immigrationDate', 'nationalInsurance'],
  evaluate({ file, derived: d }) {
    const c = file.client;
    const ni = file.nationalInsurance;
    const claim = ni?.oldAgeClaim.status ?? null;
    const unverified = [
      ...flag(d.retirementDateVerified, 'RETIREMENT_AGE.women'),
    ];
    const docs = ['צילום ת"ז', 'פרטי חשבון בנק', 'דוח תקופות ביטוח מביטוח לאומי'];

    // Immigrated at an older age → different track (special old-age benefit). Don't guess.
    if (c.immigrationDate) {
      const ageAtImmigration = monthsBetween(c.birthDate, c.immigrationDate) / 12;
      if (ageAtImmigration >= NI.immigrationAgeReviewThreshold.value) {
        return [outcome(this, {
          status: 'out_of_scope', likelihood: 'low',
          explanationHe: `עלה/תה בגיל ${Math.floor(ageAtImmigration)} — ייתכן שאינו/ה עומד/ת בתקופת הביטוח וזכאי/ת לקצבה מיוחדת במקום קצבת זקנה רגילה. בדיקה ידנית.`,
          sources: [SRC_BTL, SRC_KZ],
        })];
      }
    }

    if (claim === 'receiving') {
      return [outcome(this, { status: 'info', likelihood: 'high', explanationHe: 'מקבל/ת קצבת זקנה. ראו בדיקות התוספות (ותק, דחייה, תלויים).' })];
    }

    // Before retirement age
    if (d.asOf < d.retirementDate) {
      const openFrom = addYM(d.retirementDate, 0, -NI.claimLeadMonths.value);
      return [outcome(this, {
        status: d.asOf >= openFrom ? 'eligible' : 'info',
        likelihood: d.retirementDateVerified ? 'high' : 'medium',
        explanationHe: `גיל הזכאות ${d.retirementDate}${d.retirementDateVerified ? '' : ' (טבלת גיל פרישה לנשים — לאמת)'}. ` +
          (d.asOf >= openFrom ? 'יש להגיש תביעה עכשיו כדי שהתשלום יתחיל במועד.' : 'פתיחת משימה תתבצע אוטומטית לפני המועד.'),
        deadline: d.retirementDate, documents: docs, unverifiedParams: unverified,
        actions: d.asOf >= openFrom ? [{ kind: 'online', form: 'תביעה לקצבת אזרח ותיק', labelHe: 'הגשת תביעה מקוונת באתר ביטוח לאומי' }] : [],
        sources: [SRC_BTL],
      })];
    }

    // After retirement age, not receiving
    const missing: string[] = [];
    if (!ni || ni.insuredMonthsTotal === null) missing.push('דוח תקופות ביטוח (לבדיקת תקופת אכשרה ותוספת ותק)');
    const qp = NI.qualifyingPeriod.value;
    let insuranceOk: boolean | null = null;
    if (qp && ni && ni.insuredMonthsTotal !== null) {
      insuranceOk = ni.insuredMonthsTotal >= qp.totalMonths || (ni.insuredMonthsLast10Years ?? 0) >= qp.monthsInLast10Years;
    } else {
      unverified.push('NATIONAL_INSURANCE.qualifyingPeriod');
    }
    if (insuranceOk === false) {
      return [outcome(this, { status: 'not_eligible', likelihood: 'medium', explanationHe: 'לפי דוח תקופות הביטוח לא מתקיימת תקופת האכשרה. לבדוק השלמת תקופות / אפיקים אחרים.', unverifiedParams: unverified, sources: [SRC_BTL] })];
    }

    const pastAbsolute = d.asOf >= d.absoluteAgeDate;
    const monthsSinceEligible = monthsBetween(d.retirementDate, d.asOf);
    const retro = NI.retroactiveMonths;
    if (!retro.verified) unverified.push('NATIONAL_INSURANCE.retroactiveMonths');
    // Months already lost: from retirement date (or 70 if deferral was by choice) beyond the retroactive limit.
    const lossFrom = claim === 'deferred_by_choice' ? d.absoluteAgeDate : d.retirementDate;
    const lostMonths = Math.max(0, monthsBetween(lossFrom, d.asOf) - retro.value);

    if (claim === 'deferred_by_choice' && !pastAbsolute) {
      return [outcome(this, {
        status: 'info', likelihood: 'high',
        explanationHe: `הקצבה נדחית בבחירה; תוספת דחייה נצברת עד גיל 70 (${d.absoluteAgeDate}). בגיל 70 יש להגיש תביעה — ללא מבחן הכנסות.`,
        deadline: d.absoluteAgeDate, unverifiedParams: [...unverified, ...flag(NI.deferralIncrementBpPerYear.verified, 'NATIONAL_INSURANCE.deferralIncrementBpPerYear')],
      })];
    }

    // Income test between retirement age and 70
    const threshold = NI.years[yearOf(d.asOf)]?.incomeTestThresholdSingle;
    const earned = ni?.currentMonthlyEarnedIncome;
    let incomeNote = '';
    let status: 'eligible' | 'possibly_eligible' = 'eligible';
    if (!pastAbsolute) {
      if (earned === undefined || earned === null) { missing.push('הכנסה חודשית מעבודה (מבחן הכנסות עד גיל 70)'); status = 'possibly_eligible'; }
      else if (earned > 0) {
        if (!threshold || threshold.value === null) {
          status = 'possibly_eligible';
          unverified.push(`NATIONAL_INSURANCE.years.${yearOf(d.asOf)}.incomeTestThresholdSingle`);
          incomeNote = ' יש הכנסה מעבודה — ייתכן הפחתה במבחן הכנסות; לשקול דחייה עם תוספת.';
        } else if (earned > threshold.value) {
          status = 'possibly_eligible';
          incomeNote = ' ההכנסה מעבודה מעל סף מבחן ההכנסות — הקצבה עשויה להיות מופחתת או מאופסת; השוו מול דחייה.';
        }
      }
    }
    if (!d.retirementDateVerified) status = 'possibly_eligible';

    return [outcome(this, {
      status, likelihood: 'high',
      explanationHe: `עבר גיל הזכאות (${d.retirementDate}) ולא הוגשה תביעה${claim === 'rejected' ? ' (או שנדחתה — לבדוק עילה)' : ''}.` +
        (lostMonths > 0 ? ` כ-${lostMonths} חודשים כבר מעבר לתקופה הרטרואקטיבית (${retro.value} חודשים) — אבודים; כל חודש נוסף מתווסף.` : ` ניתן לתבוע רטרואקטיבית עד ${retro.value} חודשים.`) +
        incomeNote,
      estimatedValue: null, // basic amount null until the yearly circular is loaded
      deadline: lostMonths > 0 ? d.asOf : addYM(lossFrom, 0, retro.value),
      missing, documents: docs, unverifiedParams: unverified,
      actions: [{ kind: 'online', form: 'תביעה לקצבת אזרח ותיק', labelHe: 'הגשת תביעה לקצבת זקנה (מקוון / ייפוי כוח)' }],
      sources: [SRC_BTL, SRC_KZ],
    })];
  },
};

export const seniorityIncrementRule: Rule = {
  id: 'ni.seniority_increment',
  version: 1,
  domain: 'national_insurance',
  titleHe: 'תוספת ותק',
  reads: ['nationalInsurance.insuredMonthsTotal', 'nationalInsurance.oldAgeClaim'],
  evaluate({ file }) {
    const ni = file.nationalInsurance;
    if (!ni || ni.oldAgeClaim.status !== 'receiving') return [];
    if (ni.insuredMonthsTotal === null) {
      return [outcome(this, { status: 'missing_data', likelihood: 'low', explanationHe: 'אין דוח תקופות ביטוח — לא ניתן לבדוק תוספת ותק.', missing: ['דוח תקופות ביטוח'] })];
    }
    const years = Math.floor(ni.insuredMonthsTotal / 12);
    const extra = years - NI.seniorityStartsAfterYears.value;
    if (extra <= 0) return [];
    const pctBp = Math.min(NI.seniorityIncrementCapBp.value, extra * NI.seniorityIncrementBpPerYear.value);
    if (ni.oldAgeClaim.incrementsReceived?.seniority) return [];
    return [outcome(this, {
      status: 'possibly_eligible', likelihood: 'medium',
      explanationHe: `${years} שנות ביטוח → תוספת ותק צפויה ≈ ${pctBp / 100}%. לבדוק שהתוספת משולמת בפועל.`,
      unverifiedParams: [...flag(NI.seniorityIncrementBpPerYear.verified, 'NATIONAL_INSURANCE.seniorityIncrementBpPerYear'), ...flag(NI.seniorityIncrementCapBp.verified, 'NATIONAL_INSURANCE.seniorityIncrementCapBp')],
      actions: [{ kind: 'internal', labelHe: 'השוואת מכתב הזכאות לתוספת הצפויה' }],
      sources: [SRC_BTL],
    })];
  },
};

export const deferralIncrementRule: Rule = {
  id: 'ni.deferral_increment',
  version: 1,
  domain: 'national_insurance',
  titleHe: 'תוספת דחייה',
  reads: ['nationalInsurance.oldAgeClaim'],
  evaluate({ file, derived: d }) {
    const ni = file.nationalInsurance;
    const start = ni?.oldAgeClaim.paymentStartDate;
    if (!ni || ni.oldAgeClaim.status !== 'receiving' || !start) return [];
    const deferredMonths = monthsBetween(d.retirementDate, start);
    if (deferredMonths < 12 || ni.oldAgeClaim.incrementsReceived?.deferral) return [];
    return [outcome(this, {
      status: 'possibly_eligible', likelihood: 'medium',
      explanationHe: `התשלום החל ${deferredMonths} חודשים אחרי גיל הזכאות. אם הדחייה נבעה ממבחן הכנסות / בחירה — ייתכן שמגיעה תוספת דחייה (${NI.deferralIncrementBpPerYear.value / 100}% לשנה, לאמת).`,
      unverifiedParams: flag(NI.deferralIncrementBpPerYear.verified, 'NATIONAL_INSURANCE.deferralIncrementBpPerYear'),
      actions: [{ kind: 'internal', labelHe: 'בדיקת מכתב הזכאות לתוספת דחייה' }],
      sources: [SRC_BTL],
    })];
  },
};

export const dependentsIncrementRule: Rule = {
  id: 'ni.dependents_increment',
  version: 1,
  domain: 'national_insurance',
  titleHe: 'תוספת תלויים (בן/בת זוג, ילדים)',
  reads: ['family', 'nationalInsurance.oldAgeClaim'],
  evaluate({ file }) {
    const ni = file.nationalInsurance;
    if (!ni || ni.oldAgeClaim.status !== 'receiving' || ni.oldAgeClaim.incrementsReceived?.dependentSpouse) return [];
    const spouse = file.family.find((f) => f.relation === 'spouse');
    if (!spouse || spouse.receivesOwnOldAgePension) return [];
    return [outcome(this, {
      status: spouse.monthlyIncome === undefined ? 'missing_data' : 'possibly_eligible',
      likelihood: 'low',
      explanationHe: 'בן/בת זוג שאינו/ה מקבל/ת קצבה משלו/ה — ייתכן זכאות לתוספת תלויים, בכפוף להכנסת בן/בת הזוג (סף מחוזר ב"ל).',
      missing: spouse.monthlyIncome === undefined ? ['הכנסה חודשית של בן/בת הזוג'] : [],
      unverifiedParams: ['NATIONAL_INSURANCE.dependentSpouseIncomeThreshold'],
      sources: [SRC_BTL],
    })];
  },
};

export const incomeSupplementRule: Rule = {
  id: 'ni.income_supplement',
  version: 1,
  domain: 'national_insurance',
  titleHe: 'השלמת הכנסה / גמלת סיעוד / שארים',
  reads: ['nationalInsurance', 'client.maritalStatus'],
  evaluate({ file, derived: d }) {
    const ni = file.nationalInsurance;
    const out: RuleOutcome[] = [];
    if (ni?.oldAgeClaim.status === 'receiving' && ni.receivesIncomeSupplement !== true && d.totalQualifyingMonthlyPension === 0) {
      out.push(outcome(this, {
        status: 'possibly_eligible', likelihood: 'low',
        explanationHe: 'מקבל/ת קצבת זקנה ללא פנסיה תעסוקתית — לבדוק זכאות להשלמת הכנסה (מבחן הכנסות ורכוש).',
        unverifiedParams: ['NATIONAL_INSURANCE.incomeSupplementThresholds'],
        actions: [{ kind: 'online', labelHe: 'תביעה להשלמת הכנסה' }], sources: [SRC_BTL],
      }, 'supplement'));
    }
    if (ni?.needsHelpWithDailyActivities) {
      out.push(outcome(this, {
        status: 'possibly_eligible', likelihood: 'medium',
        explanationHe: 'הלקוח זקוק לעזרה בפעולות יומיום — הפניה להערכת תלות לגמלת סיעוד.',
        actions: [{ kind: 'refer', labelHe: 'תביעה לגמלת סיעוד' }], sources: [SRC_BTL],
      }, 'ltc'));
    }
    if (file.client.maritalStatus === 'widowed' && !ni?.receivesSurvivorsPension) {
      out.push(outcome(this, {
        status: 'out_of_scope', likelihood: 'medium',
        explanationHe: 'אלמן/ה — ייתכן זכאות לקצבת שארים (ב"ל וקרן הפנסיה של בן/בת הזוג). מודול נפרד; בדיקה ידנית.',
        sources: [SRC_BTL],
      }, 'survivors'));
    }
    return out;
  },
};

export const NATIONAL_INSURANCE_RULES: Rule[] = [
  oldAgePensionRule,
  seniorityIncrementRule,
  deferralIncrementRule,
  dependentsIncrementRule,
  incomeSupplementRule,
];
