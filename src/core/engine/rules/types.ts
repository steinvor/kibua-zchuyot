// Rules-engine contracts. A rule is a pure function from a client file to zero or
// more outcomes. Rules never write; the runner reconciles outcomes into work items.

import type { ClientFile, FixationStatus, ISODate, Agorot } from '../../model/types';
import type { FixationResult, TraceStep } from '../fixation';

export type RuleStatus =
  | 'eligible'            // the facts we have are sufficient and point to a right
  | 'possibly_eligible'   // signals present, a fact or a parameter is missing/unverified
  | 'not_eligible'
  | 'missing_data'        // can't say anything until we get X
  | 'out_of_scope'        // needs manual professional review (foreign pension, 9(5), survivors…)
  | 'info';               // status report, not a right (e.g. "161ד approved")

export type Domain = 'fixation_161d' | 'tax_refund' | 'national_insurance';
export type Likelihood = 'high' | 'medium' | 'low';

export interface Action {
  kind: 'form' | 'online' | 'collect_document' | 'call_client' | 'internal' | 'refer';
  labelHe: string;
  form?: string;            // '161ד', '135', '116', 'תביעה לקצבת זקנה'
  url?: string;
}

export interface SourceRef { title: string; url?: string }

export interface RuleOutcome {
  ruleId: string;
  ruleVersion: number;
  /** stable across runs: ruleId + subject (tax year / payer) → one RightsItem */
  key: string;
  domain: Domain;
  status: RuleStatus;
  likelihood: Likelihood;
  titleHe: string;
  explanationHe: string;
  taxYear?: number;
  /** null = not computable from what we have. Never a guess dressed as a number. */
  estimatedValue: { min: Agorot; max: Agorot; basisHe: string } | null;
  deadline?: ISODate;
  /** date after which a choice becomes (practically) irreversible */
  irreversibleAfter?: ISODate;
  /** risk flag: acting may produce tax DUE, not a refund */
  downsideRiskHe?: string;
  missing: string[];          // Hebrew, what to collect
  actions: Action[];
  documents: string[];        // Hebrew document names to attach
  sources: SourceRef[];
  unverifiedParams: string[];
  trace?: TraceStep[];
}

/** Computed once per run and shared by all rules. */
export interface DerivedFacts {
  asOf: ISODate;
  age: { years: number; months: number };
  retirementDate: ISODate;
  retirementDateVerified: boolean;
  absoluteAgeDate: ISODate;
  qualifyingPensionStart: ISODate | null;
  eligibilityDate: ISODate | null;          // max(retirement date, qualifying pension start)
  eligibilityBasis: 'retirement_age' | 'pension_start' | null;
  totalQualifyingMonthlyPension: Agorot;
  computedFixationStatus: FixationStatus;
  /** "all to pension" baseline — used by refund estimates and the unused-exemption rule */
  baselineFixation: FixationResult | null;
  baselineFixationError?: string;
  refundWindow: { year: number; deadline: ISODate }[];
}

export interface RuleContext {
  file: ClientFile;
  derived: DerivedFacts;
}

export interface Rule {
  id: string;
  version: number;
  domain: Domain;
  titleHe: string;
  /** documentation only: which ClientFile fields the rule reads */
  reads: string[];
  evaluate(ctx: RuleContext): RuleOutcome[];
}

/** helper to build outcomes with defaults */
export function outcome(rule: Rule, o: Partial<RuleOutcome> & Pick<RuleOutcome, 'status' | 'explanationHe'>, subject?: string | number): RuleOutcome {
  return {
    ruleId: rule.id,
    ruleVersion: rule.version,
    key: subject === undefined ? rule.id : `${rule.id}:${subject}`,
    domain: rule.domain,
    titleHe: rule.titleHe,
    likelihood: 'medium',
    estimatedValue: null,
    missing: [],
    actions: [],
    documents: [],
    sources: [],
    unverifiedParams: [],
    ...o,
  };
}
