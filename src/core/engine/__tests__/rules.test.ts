// Rules-engine scenarios. asOf = 2026-11-30 → refund window 2020..2025, 2020 expires 31/12/2026.

import { describe, it, expect } from 'vitest';
import type { ClientFile, TaxYearRecord, RightsItem } from '../../model/types';
import { runRules, reconcile, summarizeTaxYears } from '../rules/run';
import { refundWindow } from '../dates';

const ts = '2026-11-30T00:00:00Z';
const row = { officeId: 'o1', createdAt: ts, updatedAt: ts };
const AS_OF = '2026-11-30';

function year(y: number, over: Partial<TaxYearRecord> = {}): TaxYearRecord {
  return {
    ...row, id: `ty${y}`, clientId: 'c1', taxYear: y, incomeLines: [], taxCoordinationDone: null,
    annualReturnFiled: false, dataCompleteness: 'complete', review: { status: 'not_started' }, ...over,
  };
}

/** Man born 1958-05-01 (retirement 2025-05-01), retired from salary 2025-04-30,
 *  pension 8,000/month from 2025-05-01, no 161ד filed, NI not claimed. */
function manFile(): ClientFile {
  return {
    client: {
      ...row, id: 'c1', idNumberEnc: 'x', idNumberHash: 'h', idNumberLast4: '1234',
      firstName: 'ישראל', lastName: 'ישראלי', birthDate: '1958-05-01', sex: 'male', maritalStatus: 'married',
      isIsraeliResident: true, lifecycle: 'active', representation: {}, consentId: 'k1',
    },
    family: [{ ...row, id: 'f1', clientId: 'c1', relation: 'spouse', receivesOwnOldAgePension: true }],
    creditPointFacts: { clientId: 'c1', academicDegree: null, dischargedSoldier: null, supportsDisabledRelative: false },
    employments: [{ ...row, id: 'e1', clientId: 'c1', employerName: 'חברת חשמל', from: '1990-01-01', to: '2025-04-30', isSalariedInIsrael: true }],
    grants: [],
    pensionPayers: [{ ...row, id: 'p1', clientId: 'c1', name: 'מגדל מקפת', type: 'pension_fund', isQualifyingPension: true, startDate: '2025-05-01', monthlyGross: 800_000 }],
    commutations: [],
    fixationCase: null,
    taxYears: [
      year(2020), year(2021), year(2022), year(2023), year(2024),
      year(2025, {
        taxCoordinationDone: false,
        incomeLines: [
          { id: 'l1', sourceType: 'salary', payerName: 'חברת חשמל', months: 4, gross: 8_000_000, taxWithheld: 1_500_000, creditPointsApplied: 2.25 },
          { id: 'l2', sourceType: 'pension', payerName: 'מגדל מקפת', pensionPayerId: 'p1', months: 8, gross: 6_400_000, taxWithheld: 900_000, creditPointsApplied: 0, exemption9AApplied: 0 },
        ],
      }),
    ],
    nationalInsurance: {
      ...row, id: 'n1', clientId: 'c1', insuredMonthsTotal: 420, insuredMonthsLast10Years: 120,
      oldAgeClaim: { status: 'not_claimed' }, currentMonthlyEarnedIncome: 0,
    },
  };
}

describe('refund window', () => {
  it('Nov 2026 → 2020..2025, current year excluded', () => {
    const w = refundWindow(AS_OF);
    expect(w.map((x) => x.year)).toEqual([2020, 2021, 2022, 2023, 2024, 2025]);
    expect(w[0].deadline).toBe('2026-12-31');
  });
});

describe('rules on a man who retired in April 2025 without 161ד', () => {
  const file = manFile();
  const run = runRules(file, AS_OF);
  const byKey = (k: string) => run.outcomes.find((o) => o.key === k);

  it('derives eligibility date = max(retirement age, pension start) and 2025 basket', () => {
    expect(run.derived.retirementDate).toBe('2025-05-01');
    expect(run.derived.eligibilityDate).toBe('2025-05-01');
    expect(run.derived.computedFixationStatus).toBe('eligible_not_filed');
    expect(run.derived.baselineFixation?.fullBasket).toBe(96_751_800); // 9,430 × 57% × 180 = 967,518
  });

  it('161ד: eligible, forward value is a range, trace attached', () => {
    const o = byKey('fix.status')!;
    expect(o.status).toBe('eligible');
    expect(o.estimatedValue!.min).toBeLessThan(o.estimatedValue!.max);
    expect(o.trace?.length).toBeGreaterThan(0);
  });

  it('2025: late-161ד refund capped by pension tax withheld', () => {
    const o = byKey('refund.late_161d:2025')!;
    expect(o.status).toBe('eligible');
    expect(o.estimatedValue!.max).toBeLessThanOrEqual(900_000);
  });

  it('2025: two payers, no coordination, only one granted points → eligible, no downside flag', () => {
    const o = byKey('refund.multiple_payers:2025')!;
    expect(o.status).toBe('eligible');
    expect(o.downsideRiskHe).toBeUndefined();
  });

  it('2025: retirement year signal', () => {
    expect(byKey('refund.partial_year:2025')).toBeDefined();
  });

  it('years before eligibility produce no late-161ד outcome', () => {
    expect(byKey('refund.late_161d:2024')).toBeUndefined();
  });

  it('NI: past retirement age, not claimed → eligible, retroactive window mentioned', () => {
    const o = byKey('ni.old_age')!;
    expect(o.status).toBe('eligible');
    expect(o.unverifiedParams).toContain('NATIONAL_INSURANCE.retroactiveMonths');
  });

  it('year summary caps the band by total withheld', () => {
    const s = summarizeTaxYears(run, file).find((y) => y.year === 2025)!;
    expect(s.estimatedMax).toBeLessThanOrEqual(2_400_000);
    expect(s.signals.length).toBeGreaterThanOrEqual(3);
  });

  it('no rule threw', () => {
    expect(run.ruleErrors).toEqual([]);
  });
});

describe('women: retirement age from the verified table', () => {
  it('born 03/1960 → 62y4m → retirement 2022-07-10, table not flagged', () => {
    const f = manFile();
    f.client.sex = 'female';
    f.client.birthDate = '1960-03-10';
    const run = runRules(f, AS_OF);
    expect(run.derived.retirementDate).toBe('2022-07-10');
    expect(run.derived.retirementDateVerified).toBe(true);
    const o = run.outcomes.find((x) => x.ruleId === 'ni.old_age')!;
    expect(o.unverifiedParams).not.toContain('RETIREMENT_AGE.women');
  });
  it('born 05/1947 → 62 (boundary row)', () => {
    const f = manFile();
    f.client.sex = 'female';
    f.client.birthDate = '1947-05-01';
    expect(runRules(f, AS_OF).derived.retirementDate).toBe('2009-05-01');
  });
});

describe('double credit points → downside risk', () => {
  it('flags possible tax due', () => {
    const f = manFile();
    f.taxYears[5].incomeLines[1].creditPointsApplied = 2.25;
    const o = runRules(f, AS_OF).outcomes.find((x) => x.key === 'refund.multiple_payers:2025')!;
    expect(o.downsideRiskHe).toBeDefined();
    expect(o.likelihood).toBe('low');
  });
});

describe('161ד amendment detection', () => {
  it('new exempt grant after filing → amendment_needed', () => {
    const f = manFile();
    f.fixationCase = {
      ...row, id: 'fc1', clientId: 'c1', status: 'approved', statusHistory: [],
      filed: { at: '2025-06-01', channel: 'representative_system' },
    };
    f.grants.push({
      ...row, id: 'g9', clientId: 'c1', employmentId: 'e1', paidOn: '2026-02-01', grossAmount: 10_000_000,
      exemptAmount: 10_000_000, taxableAmount: 0, treatment: 'exempt', yearsOfService: 5,
    });
    expect(runRules(f, AS_OF).derived.computedFixationStatus).toBe('amendment_needed');
  });
});

describe('reconcile never overwrites human work status', () => {
  it('keeps workStatus, flags engine change', () => {
    const run = runRules(manFile(), AS_OF);
    const existing: RightsItem[] = [{
      ...row, id: 'i1', clientId: 'c1', outcomeKey: 'refund.multiple_payers:2025', ruleId: 'refund.multiple_payers',
      domain: 'tax_refund', taxYear: 2025, workStatus: 'waiting_authority', lastEngineStatus: 'possibly_eligible',
      lastRunId: 'r0', engineChangedSinceReview: false, priorityScore: 0, documentIds: [],
    }];
    const plan = reconcile('c1', 'o1', 'r1', run, existing);
    const u = plan.update.find((x) => x.id === 'i1')!;
    expect(u.patch.workStatus).toBeUndefined();
    expect(u.patch.engineChangedSinceReview).toBe(true);
    expect(plan.create.some((c) => c.outcomeKey === 'fix.status')).toBe(true);
  });
});
