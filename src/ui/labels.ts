import type { FixationStatus, GrantTreatment, MaritalStatus, PensionPayerType, TaxYearReviewStatus, WorkStatus } from '../core/model/types';
import type { RuleStatus } from '../core/engine/rules/types';

export const FIXATION_STATUS: Record<FixationStatus, { he: string; tone: string }> = {
  not_applicable: { he: 'לא רלוונטי', tone: 'b-info' },
  not_yet_eligible: { he: 'טרם הגיע יום הזכאות', tone: 'b-info' },
  eligible_not_filed: { he: 'זכאי — לא הוגש', tone: 'b-bad' },
  scenarios_in_progress: { he: 'בבניית תרחישים', tone: 'b-accent' },
  awaiting_signoff: { he: 'ממתין לאישור וחתימה', tone: 'b-warn' },
  filed: { he: 'הוגש', tone: 'b-accent' },
  approved: { he: 'אושר', tone: 'b-good' },
  amendment_needed: { he: 'נדרש תיקון קיבוע', tone: 'b-bad' },
  out_of_scope: { he: 'דורש בדיקה ידנית', tone: 'b-warn' },
};

export const RULE_STATUS: Record<RuleStatus, { he: string; tone: string }> = {
  eligible: { he: 'זכאי', tone: 'b-good' },
  possibly_eligible: { he: 'ייתכן שזכאי — לבדוק', tone: 'b-warn' },
  not_eligible: { he: 'לא זכאי', tone: 'b-info' },
  missing_data: { he: 'חסרים נתונים', tone: 'b-accent' },
  out_of_scope: { he: 'בדיקה ידנית', tone: 'b-warn' },
  info: { he: 'מידע', tone: 'b-info' },
};

export const WORK_STATUS: Record<WorkStatus, string> = {
  new: 'חדש',
  in_progress: 'בטיפול',
  waiting_client: 'ממתין ללקוח',
  waiting_authority: 'ממתין לרשות',
  filed: 'הוגש',
  won: 'התקבל',
  rejected: 'נדחה',
  not_relevant: 'לא רלוונטי',
  expired: 'פג תוקף',
};

export const REVIEW_STATUS: Record<TaxYearReviewStatus, string> = {
  not_started: 'לא התחיל',
  documents_requested: 'נתבקשו מסמכים',
  documents_received: 'התקבלו מסמכים',
  analysed_no_refund: 'נבדק — אין החזר',
  analysed_refund_expected: 'נבדק — צפוי החזר',
  filed: 'הוגש',
  assessment_received: 'התקבלה שומה',
  refund_received: 'התקבל החזר',
  tax_due: 'נמצא חוב מס',
  expired: 'פג תוקף',
};

export const DOMAIN: Record<string, string> = {
  fixation_161d: 'קיבוע זכויות (161ד)',
  tax_refund: 'החזרי מס',
  national_insurance: 'ביטוח לאומי',
  other: 'אחר',
};

export const PAYER_TYPE: Record<PensionPayerType, string> = {
  pension_fund: 'קרן פנסיה',
  budgetary: 'פנסיה תקציבית',
  insurance_policy: 'ביטוח מנהלים',
  provident_annuity: 'קופת גמל לקצבה',
  foreign: 'פנסיה מחו"ל',
  survivor: 'קצבת שארים',
};

export const GRANT_TREATMENT: Record<GrantTreatment, string> = {
  exempt: 'פטור',
  taxable: 'חייב במס',
  continuity_severance: 'רצף פיצויים',
  continuity_pension: 'רצף קצבה',
};

export const MARITAL: Record<MaritalStatus, string> = {
  single: 'רווק/ה',
  married: 'נשוי/אה',
  divorced: 'גרוש/ה',
  widowed: 'אלמן/ה',
  common_law: 'ידוע/ה בציבור',
};
