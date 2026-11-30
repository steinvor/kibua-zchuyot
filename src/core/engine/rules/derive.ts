// Facts computed once per run and shared by every rule (eligibility date, 161ד status,
// baseline fixation, refund window). Keeps rules small and consistent with each other.

import type { ClientFile, FixationStatus, ISODate } from '../../model/types';
import { calculateFixation, type FixationResult } from '../fixation';
import { maxDate, minDate, monthKey, monthsBetween, refundWindow, retirementDate, absoluteAgeDate } from '../dates';
import { MissingParamError } from '../../params/il-pension';
import type { DerivedFacts } from './types';

export function qualifyingPayers(file: ClientFile) {
  return file.pensionPayers.filter((p) => p.isQualifyingPension === true && (!p.endDate || p.endDate >= p.startDate));
}

export function computeDerived(file: ClientFile, asOf: ISODate): DerivedFacts {
  const c = file.client;
  const ageMonths = monthsBetween(c.birthDate, asOf);
  const ret = retirementDate(c.birthDate, c.sex);
  const qp = qualifyingPayers(file);
  const pensionStart = qp.length ? minDate(...qp.map((p) => p.startDate)) : null;
  const eligibilityDate = pensionStart ? maxDate(ret.date, pensionStart) : null;
  const eligibilityBasis = !eligibilityDate ? null : eligibilityDate === ret.date ? 'retirement_age' : 'pension_start';
  const totalPension = qp.filter((p) => !p.endDate || p.endDate >= asOf).reduce((s, p) => s + p.monthlyGross, 0);

  let baseline: FixationResult | null = null;
  let baselineError: string | undefined;
  if (eligibilityDate) {
    try {
      baseline = calculateFixation({
        eligibilityDate,
        cpiAtEligibility: file.cpiByMonth?.[monthKey(eligibilityDate)],
        grants: file.grants.map((g) => ({
          id: g.id,
          exemptAmount: g.exemptAmount,
          paidOn: g.paidOn,
          yearsOfService: g.yearsOfService,
          yearsInWindow: g.yearsInWindow,
          cpiAtPayment: g.cpiAtPayment,
          treatment: g.treatment,
        })),
        // commutations made under THIS fixation are the allocation, not a past deduction
        pastExemptCommutations: file.commutations
          .filter((x) => x.wasExempt && x.underFixationCaseId !== file.fixationCase?.id)
          .map((x) => ({ id: x.id, amount: x.amount, date: x.date })),
        allocation: { commutationNow: 0, toTaxableGrants: 0 },
        monthlyPension: totalPension || undefined,
      });
    } catch (e) {
      baselineError = e instanceof MissingParamError ? e.message : String(e);
    }
  }

  return {
    asOf,
    age: { years: Math.floor(ageMonths / 12), months: ageMonths % 12 },
    retirementDate: ret.date,
    retirementDateVerified: ret.verified,
    absoluteAgeDate: absoluteAgeDate(c.birthDate),
    qualifyingPensionStart: pensionStart,
    eligibilityDate,
    eligibilityBasis,
    totalQualifyingMonthlyPension: totalPension,
    computedFixationStatus: computeFixationStatus(file, asOf, eligibilityDate),
    baselineFixation: baseline,
    baselineFixationError: baselineError,
    refundWindow: refundWindow(asOf),
  };
}

/**
 * Derived 161ד status. Stored status = what the office recorded; this = what the facts imply.
 * Precedence: out_of_scope > amendment_needed > stored progress > eligibility timing.
 */
export function computeFixationStatus(file: ClientFile, asOf: ISODate, eligibilityDate: ISODate | null): FixationStatus {
  const fc = file.fixationCase;
  const payers = file.pensionPayers;
  const hasQualifying = payers.some((p) => p.isQualifyingPension === true);
  const needsReview = payers.some((p) => p.isQualifyingPension === null || p.type === 'foreign' || p.type === 'survivor');
  const disability = file.creditPointFacts?.disability9_5;

  if (!hasQualifying) return needsReview || disability ? 'out_of_scope' : 'not_applicable';
  if (needsReview || disability) return 'out_of_scope';

  if (fc && (fc.status === 'filed' || fc.status === 'approved') && fc.filed) {
    const filedAt = fc.filed.at;
    const newGrant = file.grants.some((g) => g.paidOn > filedAt && (g.treatment === 'exempt' || g.treatment === 'taxable'));
    const newPayer = payers.some((p) => p.isQualifyingPension && p.startDate > filedAt);
    const newExemptCommutation = file.commutations.some((x) => x.wasExempt && x.date > filedAt && x.underFixationCaseId !== fc.id);
    if (newGrant || newPayer || newExemptCommutation) return 'amendment_needed';
    return fc.status;
  }
  if (fc && (fc.status === 'scenarios_in_progress' || fc.status === 'awaiting_signoff' || fc.status === 'amendment_needed')) {
    return fc.status;
  }
  if (!eligibilityDate) return 'not_applicable';
  return eligibilityDate > asOf ? 'not_yet_eligible' : 'eligible_not_filed';
}

/** months of year Y on or after date d (0..12) */
export function monthsInYearFrom(year: number, d: ISODate): number {
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;
  if (d >= end) return 0;
  if (d <= start) return 12;
  return monthsBetween(d.slice(0, 7) + '-01', end);
}
