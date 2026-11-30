// Data model for the מיצוי זכויות client-management system.
//
// Conventions
// - Money: integer agorot (number). 1 ₪ = 100. Never floats of shekels in storage.
// - Dates: ISO 'YYYY-MM-DD' strings in storage, dd/mm/yyyy only in the UI.
// - Every row carries officeId (tenant) for row-level security.
// - "Facts" (what we know about the client) are separate from "derived results"
//   (engine outputs) and from "work" (tasks the office does). Engine results are
//   immutable snapshots; office work items reference them but are never
//   overwritten by a re-run.

import type { ISODate } from '../params/il-pension';
export type { ISODate };

export type Agorot = number;
export type Id = string;

interface Row {
  id: Id;
  officeId: Id;
  createdAt: string; // ISO timestamp
  updatedAt: string;
}

// ===========================================================================
// 1. People
// ===========================================================================

export type Sex = 'male' | 'female';
export type MaritalStatus = 'single' | 'married' | 'divorced' | 'widowed' | 'common_law';

export interface Client extends Row {
  /** ת"ז — encrypted at rest (envelope encryption). Validate check digit before saving. */
  idNumberEnc: string;
  /** blind index (HMAC) for exact-match search without decrypting */
  idNumberHash: string;
  idNumberLast4: string;
  firstName: string;
  lastName: string;
  birthDate: ISODate;
  sex: Sex;                       // needed for retirement age and credit points
  maritalStatus: MaritalStatus;
  phone?: string;
  email?: string;
  address?: { street?: string; city: string; zip?: string };
  assessingOffice?: string;       // פקיד שומה
  isIsraeliResident: boolean;
  immigrationDate?: ISODate;      // עולה — affects NI eligibility and credit points
  livesAbroad?: boolean;
  deceasedAt?: ISODate;
  lifecycle: 'lead' | 'intake' | 'active' | 'monitoring' | 'closed';
  assignedAdvisorId?: Id;
  /** Office representation powers — without these the office cannot file */
  representation: {
    taxAuthority?: { powerOfAttorneyDocId: Id; representativeUserId: Id; validFrom: ISODate; validUntil?: ISODate };
    nationalInsurance?: { powerOfAttorneyDocId: Id; validFrom: ISODate; validUntil?: ISODate };
  };
  consentId: Id;                  // → ConsentRecord, required before any data is stored beyond lead
}

export interface FamilyMember extends Row {
  clientId: Id;
  relation: 'spouse' | 'child';
  birthDate?: ISODate;
  sex?: Sex;
  /** spouse only — for NI dependent-spouse increment and income test */
  monthlyIncome?: Agorot;
  receivesOwnOldAgePension?: boolean;
  disabilityPercent?: number;
}

/** Facts needed for credit points beyond resident/woman. Kept explicit so "unknown" != "no". */
export interface CreditPointFacts {
  clientId: Id;
  academicDegree?: { type: 'BA' | 'MA' | 'PhD' | 'professional'; completedOn: ISODate } | null;
  dischargedSoldier?: { releasedOn: ISODate } | null;
  disability9_5?: { percent: number; from: ISODate; to?: ISODate } | null; // ס' 9(5) — out of 161ד scope
  supportsDisabledRelative?: boolean | null;
  /** null = not asked yet → rules return missing_data, not "no" */
}

// ===========================================================================
// 2. Career, grants, pensions (inputs to 161ד)
// ===========================================================================

export interface Employment extends Row {
  clientId: Id;
  employerName: string;
  employerDeductionsFileNo?: string;
  from: ISODate;
  to?: ISODate;
  /** Only salaried work in Israel counts toward "years of service" for the 32-year rule */
  isSalariedInIsrael: boolean;
  endReason?: 'retirement' | 'resignation' | 'dismissal' | 'other';
}

export type GrantTreatment =
  | 'exempt'                 // פטור לפי 9(7א) — deducted from the basket (×1.35)
  | 'taxable'                // חייב — candidate for spreading (8(ג)) or 161ד allocation
  | 'continuity_severance'   // רצף פיצויים — not deducted
  | 'continuity_pension';    // רצף קצבה — not deducted

export interface Grant extends Row {
  clientId: Id;
  employmentId: Id;
  paidOn: ISODate;
  grossAmount: Agorot;
  exemptAmount: Agorot;
  taxableAmount: Agorot;
  treatment: GrantTreatment;
  /** years of salaried service this grant was for (from Form 161) */
  yearsOfService: number;
  /** optional override when the service period straddles the 32-year window */
  yearsInWindow?: number;
  /** CPI (מדד) at payment, for indexation to the eligibility date — לאמת method */
  cpiAtPayment?: number;
  spreading?: { requested: boolean; years?: number; direction?: 'forward' | 'backward'; rulingDocId?: Id };
  form161DocId?: Id;
}

export type PensionPayerType = 'pension_fund' | 'budgetary' | 'insurance_policy' | 'provident_annuity' | 'foreign' | 'survivor';

export interface PensionPayer extends Row {
  clientId: Id;
  name: string;
  deductionsFileNo?: string;      // תיק ניכויים
  type: PensionPayerType;
  /** קצבה מזכה? foreign and survivor pensions are flagged for review, not auto-true */
  isQualifyingPension: boolean | null;
  startDate: ISODate;
  endDate?: ISODate;
  monthlyGross: Agorot;
  /** has this payer been applying a 9א exemption on payslips? */
  exemptionAppliedSince?: ISODate;
}

export interface Commutation extends Row {
  clientId: Id;
  payerId: Id;
  date: ISODate;
  amount: Agorot;
  wasExempt: boolean;             // exempt commutations are deducted at face value
  underFixationCaseId?: Id;       // set if this commutation was the 161ד allocation
}

// ===========================================================================
// 3. Form 161ד — the fixation case (status machine + immutable scenarios)
// ===========================================================================

/**
 * 161ד status. Stored status is what the office *knows happened* (filed, approved).
 * The engine separately derives a *computed* status (e.g. eligible_not_filed,
 * amendment_suspected) from the facts; the UI shows both when they disagree.
 */
export type FixationStatus =
  | 'not_applicable'        // no qualifying pension expected
  | 'not_yet_eligible'      // eligibility date in the future
  | 'eligible_not_filed'    // past eligibility, nothing filed — money is being lost monthly
  | 'scenarios_in_progress' // advisor is modelling allocations
  | 'awaiting_signoff'      // recommendation ready, needs licensed professional + client signature
  | 'filed'                 // submitted (personal area / representative system / paper)
  | 'approved'              // אישור פקיד שומה received; exemption applied by payers
  | 'amendment_needed'      // תיקון קיבוע suspected (new grant, new payer, error)
  | 'out_of_scope';         // foreign pension, 9(5) disability, survivor-only: manual review

export interface FixationCase extends Row {
  clientId: Id;
  status: FixationStatus;
  eligibilityDate?: ISODate;              // computed, frozen at signoff
  eligibilityBasis?: 'retirement_age' | 'pension_start';
  selectedScenarioId?: Id;
  signedOff?: { byUserId: Id; licenseType: LicenseType; at: string };
  clientSignedAt?: string;
  filed?: { at: ISODate; channel: 'personal_area' | 'representative_system' | 'paper'; referenceNo?: string; docId?: Id };
  approval?: { receivedAt: ISODate; docId: Id };
  /** first pension payment with the exemption — starts the commutation lock window */
  firstExemptPaymentDate?: ISODate;
  paramsVersion?: string;                 // parameters used by the selected scenario
  statusHistory: { from: FixationStatus; to: FixationStatus; at: string; byUserId: Id; reason?: string }[];
}

/** Immutable. A change creates a new scenario so the office can show what was recommended and why. */
export interface FixationScenario {
  id: Id;
  officeId: Id;
  fixationCaseId: Id;
  label: string;                          // "הכל לקצבה", "200,000 להיוון"
  paramsVersion: string;
  engineVersion: string;
  inputSnapshot: unknown;                 // FixationInput, frozen
  allocation: { commutationNow: Agorot; toTaxableGrants: Agorot };
  result: unknown;                        // FixationResult incl. trace
  lifetimeComparison?: { assumedLifeExpectancyAge: number; netValue: Agorot }; // for option comparison
  createdBy: Id;
  createdAt: string;
}

// ===========================================================================
// 4. Tax years — the 6-year refund window
// ===========================================================================

export type IncomeSourceType = 'salary' | 'pension' | 'national_insurance' | 'grant' | 'capital' | 'rent' | 'self_employed' | 'other';

/** One line per payer per tax year, usually transcribed from Form 106. */
export interface IncomeLine {
  id: Id;
  sourceType: IncomeSourceType;
  payerName: string;
  payerFileNo?: string;
  pensionPayerId?: Id;
  employmentId?: Id;
  months: number;                         // months paid in the year (1–12)
  gross: Agorot;
  taxWithheld: Agorot;
  creditPointsApplied?: number;           // from Form 106
  exemption9AApplied?: Agorot;            // exempt pension amount the payer applied
  deposits?: { pensionSelf?: Agorot; lifeInsurance?: Agorot; studyFund?: Agorot };
  form106DocId?: Id;
}

/** What the office knows about one tax year of one client. One row per (client, year). */
export interface TaxYearRecord extends Row {
  clientId: Id;
  taxYear: number;
  incomeLines: IncomeLine[];
  /** true / false / null = unknown. Unknown blocks a confident answer. */
  taxCoordinationDone: boolean | null;    // תיאום מס (Form 116)
  annualReturnFiled: boolean | null;      // דוח שנתי (1301) — if filed, a refund is via amendment, not 135
  personalDepositsNotOnPayslip?: { pension?: Agorot; lifeInsurance?: Agorot } | null; // §45א/§47
  donationsWithReceipts?: Agorot | null;  // §46
  dataCompleteness: 'none' | 'partial' | 'complete'; // advisor's judgement: all 106s collected?
  /** Office workflow for this year */
  review: TaxYearReview;
}

export type TaxYearReviewStatus =
  | 'not_started'
  | 'documents_requested'
  | 'documents_received'
  | 'analysed_no_refund'
  | 'analysed_refund_expected'
  | 'filed'                     // Form 135 / online request submitted
  | 'assessment_received'       // שומה
  | 'refund_received'
  | 'tax_due'                   // filing revealed underpayment (e.g. uncoordinated payers)
  | 'expired';                  // out of the 6-year window before filing

export interface TaxYearReview {
  status: TaxYearReviewStatus;
  filedAt?: ISODate;
  filedChannel?: 'online' | 'representative' | 'paper';
  refundAmount?: Agorot;                  // actual, from the assessment
  assessmentDocId?: Id;
  notes?: string;
}

// ===========================================================================
// 5. National Insurance
// ===========================================================================

export interface NationalInsuranceProfile extends Row {
  clientId: Id;
  /** from the NI insurance-record statement (דוח תקופות ביטוח); null = not obtained */
  insuredMonthsTotal: number | null;
  insuredMonthsLast10Years: number | null;
  insuranceRecordDocId?: Id;
  oldAgeClaim: {
    status: 'not_claimed' | 'claimed' | 'receiving' | 'rejected' | 'deferred_by_choice';
    claimFiledAt?: ISODate;
    paymentStartDate?: ISODate;
    monthlyAmount?: Agorot;
    incrementsReceived?: { seniority?: boolean; deferral?: boolean; dependentSpouse?: boolean; children?: boolean };
  };
  /** monthly earned income (work) — for the income test between retirement age and 70 */
  currentMonthlyEarnedIncome?: Agorot | null;
  receivesIncomeSupplement?: boolean | null;  // השלמת הכנסה
  receivesSurvivorsPension?: boolean | null;
  needsHelpWithDailyActivities?: boolean | null; // trigger for גמלת סיעוד referral
}

// ===========================================================================
// 6. Engine outputs and office work
// ===========================================================================

/** Immutable snapshot of one engine run. Lets you answer "what did the system say on date X and why". */
export interface RuleEvaluationRun {
  id: Id;
  officeId: Id;
  clientId: Id;
  asOf: ISODate;
  engineVersion: string;
  paramsVersion: string;
  inputHash: string;                      // hash of the ClientFile snapshot
  outcomes: unknown[];                    // RuleOutcome[] (see engine/rules/types.ts)
  createdBy: Id | 'system';
  createdAt: string;
}

export type WorkStatus =
  | 'new'
  | 'in_progress'
  | 'waiting_client'
  | 'waiting_authority'
  | 'filed'
  | 'won'
  | 'rejected'
  | 'not_relevant'
  | 'expired';

/**
 * A unit of work derived from an outcome. Keyed by outcome key
 * (e.g. "refund.unused_credit_points:2021") so re-runs update the same item.
 * Human-set workStatus is never overwritten by the engine.
 */
export interface RightsItem extends Row {
  clientId: Id;
  outcomeKey: string;
  ruleId: string;
  domain: 'fixation_161d' | 'tax_refund' | 'national_insurance' | 'other';
  taxYear?: number;
  workStatus: WorkStatus;
  lastEngineStatus: string;               // RuleStatus at last run
  lastRunId: Id;
  engineChangedSinceReview: boolean;      // raise a flag when the engine's view changed
  estimatedValue?: { min: Agorot; max: Agorot } | null;
  actualValue?: Agorot;                   // what was actually received
  deadline?: ISODate;
  priorityScore: number;
  assignedTo?: Id;
  notes?: string;
  documentIds: Id[];
}

export type DocumentType =
  | 'id_copy' | 'form_106' | 'form_161' | 'form_161d' | 'form_161d_approval'
  | 'form_135' | 'form_116' | 'tax_assessment' | 'pension_payer_confirmation'
  | 'ni_insurance_record' | 'ni_decision' | 'power_of_attorney' | 'deposit_certificate'
  | 'donation_receipt' | 'disability_decision' | 'other';

export interface DocumentRecord extends Row {
  clientId: Id;
  type: DocumentType;
  taxYear?: number;
  storageKey: string;                     // encrypted object storage
  sha256: string;
  originalFileName: string;
  uploadedBy: Id;
  retentionUntil?: ISODate;
}

// ===========================================================================
// 7. Users, consent, audit (Privacy Protection Law, Amendment 13; Data Security Regs 2017)
// ===========================================================================

export type LicenseType = 'cpa' | 'tax_advisor' | 'lawyer' | 'pension_advisor' | 'none';

export interface User {
  id: Id;
  officeId: Id;
  name: string;
  role: 'owner' | 'advisor' | 'assistant' | 'read_only';
  license: { type: LicenseType; number?: string };
  /** only licensed users may sign off a 161ד recommendation or file as representative */
  mfaEnabled: boolean;
}

export interface ConsentRecord {
  id: Id;
  officeId: Id;
  clientId: Id;
  givenAt: string;
  purposes: ('rights_check' | 'tax_representation' | 'ni_representation' | 'marketing')[];
  docId: Id;
  withdrawnAt?: string;
}

export interface AuditLogEntry {
  id: Id;
  officeId: Id;
  at: string;
  userId: Id;
  action: 'view' | 'create' | 'update' | 'delete' | 'export' | 'decrypt_id' | 'download_document' | 'run_engine' | 'sign_off';
  entity: string;
  entityId: Id;
  clientId?: Id;
  diff?: unknown;                          // without decrypted sensitive values
}

// ===========================================================================
// 8. Aggregate the engine consumes (read model, assembled by the repository layer)
// ===========================================================================

export interface ClientFile {
  client: Client;
  family: FamilyMember[];
  creditPointFacts: CreditPointFacts | null;
  employments: Employment[];
  grants: Grant[];
  pensionPayers: PensionPayer[];
  commutations: Commutation[];
  fixationCase: FixationCase | null;
  taxYears: TaxYearRecord[];
  nationalInsurance: NationalInsuranceProfile | null;
  /** CPI values keyed by ISO month 'YYYY-MM' — from a CBS feed, not typed by hand */
  cpiByMonth?: Record<string, number>;
}
