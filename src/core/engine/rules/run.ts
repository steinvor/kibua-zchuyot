// Runner: derive facts → evaluate every rule → score → (separately) reconcile into work items.
// Pure. Persistence (RuleEvaluationRun, RightsItem upserts, AuditLog) happens in the service layer.

import { PARAMS_VERSION } from '../../params/il-pension';
import type { ClientFile, ISODate, RightsItem, WorkStatus } from '../../model/types';
import { daysBetween } from '../dates';
import { computeDerived } from './derive';
import { FIXATION_RULES } from './fixation-rules';
import { TAX_REFUND_RULES } from './tax-refund-rules';
import { NATIONAL_INSURANCE_RULES } from './national-insurance-rules';
import type { DerivedFacts, Rule, RuleOutcome, RuleStatus } from './types';

export const ENGINE_VERSION = 'rights-engine-1.0.0';
export const ALL_RULES: Rule[] = [...FIXATION_RULES, ...TAX_REFUND_RULES, ...NATIONAL_INSURANCE_RULES];

export interface ScoredOutcome extends RuleOutcome { priorityScore: number }

export interface RunResult {
  asOf: ISODate;
  engineVersion: string;
  paramsVersion: string;
  derived: DerivedFacts;
  outcomes: ScoredOutcome[];        // sorted, highest priority first
  ruleErrors: { ruleId: string; message: string }[];
}

export function runRules(file: ClientFile, asOf: ISODate, rules: Rule[] = ALL_RULES): RunResult {
  const derived = computeDerived(file, asOf);
  const ctx = { file, derived };
  const outcomes: ScoredOutcome[] = [];
  const ruleErrors: RunResult['ruleErrors'] = [];
  for (const rule of rules) {
    try {
      for (const o of rule.evaluate(ctx)) outcomes.push({ ...o, priorityScore: score(o, asOf) });
    } catch (e) {
      // One broken rule must not hide the others; surface it as a work item instead.
      ruleErrors.push({ ruleId: rule.id, message: e instanceof Error ? e.message : String(e) });
    }
  }
  outcomes.sort((a, b) => b.priorityScore - a.priorityScore);
  return { asOf, engineVersion: ENGINE_VERSION, paramsVersion: PARAMS_VERSION, derived, outcomes, ruleErrors };
}

// ---------------------------------------------------------------------------
// Priority = status × likelihood × log(value) + urgency.
// log keeps one big item from burying many medium ones; unknown value counts as
// ~1,000 ₪ so "not computable" never means "not important".
// ---------------------------------------------------------------------------
const STATUS_W: Record<RuleStatus, number> = {
  eligible: 1, possibly_eligible: 0.6, out_of_scope: 0.4, missing_data: 0.3, info: 0.1, not_eligible: 0,
};
const LIKELIHOOD_W = { high: 1, medium: 0.6, low: 0.3 } as const;

export function score(o: RuleOutcome, asOf: ISODate): number {
  const mid = o.estimatedValue ? (o.estimatedValue.min + o.estimatedValue.max) / 2 / 100 : 1000;
  let s = STATUS_W[o.status] * LIKELIHOOD_W[o.likelihood] * (1 + Math.log10(1 + mid));
  if (o.downsideRiskHe) s *= 0.7;
  if (o.deadline && STATUS_W[o.status] > 0.1) {
    const days = daysBetween(asOf, o.deadline);
    s += days <= 0 ? 5 : days <= 90 ? 3 : days <= 365 ? 1 : 0;
  }
  if (o.irreversibleAfter) {
    const days = daysBetween(asOf, o.irreversibleAfter);
    if (days >= 0 && days <= 30) s += 5;
  }
  return Math.round(s * 100) / 100;
}

// ---------------------------------------------------------------------------
// Reconcile outcomes with the office's work items.
// - New actionable outcome → new item (workStatus 'new').
// - Existing item → engine fields refreshed; workStatus is NEVER changed by the engine,
//   except deadline expiry of untouched/in-progress items.
// - Engine view changed (status flip, or signal disappeared) → engineChangedSinceReview.
// ---------------------------------------------------------------------------
const ACTIONABLE: RuleStatus[] = ['eligible', 'possibly_eligible', 'missing_data', 'out_of_scope'];
const EXPIRABLE: WorkStatus[] = ['new', 'in_progress', 'waiting_client'];

export interface ReconcilePlan {
  create: Omit<RightsItem, 'id' | 'createdAt' | 'updatedAt'>[];
  update: { id: string; patch: Partial<RightsItem> }[];
}

export function reconcile(clientId: string, officeId: string, runId: string, run: RunResult, existing: RightsItem[]): ReconcilePlan {
  const byKey = new Map(existing.map((i) => [i.outcomeKey, i]));
  const seen = new Set<string>();
  const plan: ReconcilePlan = { create: [], update: [] };

  for (const o of run.outcomes) {
    seen.add(o.key);
    const item = byKey.get(o.key);
    const engineFields = {
      lastEngineStatus: o.status,
      lastRunId: runId,
      estimatedValue: o.estimatedValue ? { min: o.estimatedValue.min, max: o.estimatedValue.max } : null,
      deadline: o.deadline,
      priorityScore: o.priorityScore,
    };
    if (!item) {
      if (!ACTIONABLE.includes(o.status)) continue;
      plan.create.push({
        officeId, clientId, outcomeKey: o.key, ruleId: o.ruleId, domain: o.domain, taxYear: o.taxYear,
        workStatus: 'new', engineChangedSinceReview: false, documentIds: [], ...engineFields,
      });
      continue;
    }
    const patch: Partial<RightsItem> = { ...engineFields };
    if (item.lastEngineStatus !== o.status) patch.engineChangedSinceReview = true;
    if (o.deadline && o.deadline < run.asOf && EXPIRABLE.includes(item.workStatus)) patch.workStatus = 'expired';
    plan.update.push({ id: item.id, patch });
  }

  for (const item of existing) {
    if (seen.has(item.outcomeKey) || item.lastEngineStatus === 'no_longer_signalled') continue;
    plan.update.push({ id: item.id, patch: { lastEngineStatus: 'no_longer_signalled', lastRunId: runId, engineChangedSinceReview: true } });
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Year view for the "6 years" screen: one row per tax year, signals merged.
// ---------------------------------------------------------------------------
export interface TaxYearSummary {
  year: number;
  deadline: ISODate;
  daysToDeadline: number;
  signals: { ruleId: string; status: RuleStatus; titleHe: string }[];
  estimatedMin: number;
  estimatedMax: number;
  hasUnestimatedSignals: boolean;
  hasDownsideRisk: boolean;
  missing: string[];
}

export function summarizeTaxYears(run: RunResult, file: ClientFile): TaxYearSummary[] {
  return run.derived.refundWindow.map(({ year, deadline }) => {
    const os = run.outcomes.filter((o) => o.domain === 'tax_refund' && o.taxYear === year);
    const valued = os.filter((o) => o.estimatedValue && (o.status === 'eligible' || o.status === 'possibly_eligible'));
    const rec = file.taxYears.find((t) => t.taxYear === year);
    const withheld = rec ? rec.incomeLines.reduce((s, l) => s + l.taxWithheld, 0) : Infinity;
    return {
      year, deadline,
      daysToDeadline: daysBetween(run.asOf, deadline),
      signals: os.map((o) => ({ ruleId: o.ruleId, status: o.status, titleHe: o.titleHe })),
      // Signals can overlap (they compete for the same withheld tax), so both ends are capped by it.
      estimatedMin: Math.min(withheld, valued.reduce((s, o) => s + o.estimatedValue!.min, 0)),
      estimatedMax: Math.min(withheld, valued.reduce((s, o) => s + o.estimatedValue!.max, 0)),
      hasUnestimatedSignals: os.some((o) => !o.estimatedValue && (o.status === 'eligible' || o.status === 'possibly_eligible')),
      hasDownsideRisk: os.some((o) => !!o.downsideRiskHe),
      missing: [...new Set(os.flatMap((o) => o.missing))],
    };
  });
}
