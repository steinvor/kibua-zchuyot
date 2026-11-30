// Worked examples from the skill's references/calculation-rules.md §8 (tax year 2026:
// ceiling 9,430, rate 57.5%). Amounts in agorot. Run with vitest.

import { describe, it, expect } from 'vitest';
import { calculateFixation, monthlyExemptForYear, type FixationInput } from '../fixation';
import { Frac } from '../money';

const base = (over: Partial<FixationInput> = {}): FixationInput => ({
  eligibilityDate: '2026-03-01',
  grants: [],
  pastExemptCommutations: [],
  allocation: { commutationNow: 0, toTaxableGrants: 0 },
  ...over,
});
const grant = (amountShekels: number, years: number) => ({
  id: 'g1', exemptAmount: amountShekels * 100, paidOn: '2026-01-15', yearsOfService: years, treatment: 'exempt' as const,
});

describe('קיבוע זכויות — דוגמאות מחושבות', () => {
  it('1: no grants, all to pension, pension 8,000', () => {
    const r = calculateFixation(base({ monthlyPension: 800_000 }));
    expect(r.fullBasket).toBe(97_600_500);          // 976,005 ₪
    expect(r.remainingBasket).toBe(97_600_500);
    expect(r.monthlyExempt).toBe(542_225);          // 5,422.25
    expect(r.monthlyTaxable).toBe(257_775);         // 2,577.75
  });

  it('2: one grant 300,000 inside the window (already indexed)', () => {
    const r = calculateFixation(base({ grants: [grant(300_000, 30)] }));
    expect(r.grantsDeduction).toBe(40_500_000);     // 405,000
    expect(r.remainingBasket).toBe(57_100_500);     // 571,005
    expect(r.possibleMonthlyExempt).toBe(317_225);  // 3,172.25
    expect(r.pensionShareDisplay).toBeCloseTo(0.58504, 5);
    // 2027 projection: share fixed, rate 62.5% (unverified)
    const y27 = monthlyExemptForYear(r.pensionShare, 2027);
    expect(y27.possible).toBe(344_810);             // ≈ 3,448.10
    expect(y27.unverifiedParams).toContain('TAX_YEARS.2027.exemptionRateBp');
  });

  it('3: 40 years of work → 32/40 pro-rating, 200,000 commutation', () => {
    const r = calculateFixation(base({ grants: [grant(400_000, 40)], allocation: { commutationNow: 20_000_000, toTaxableGrants: 0 } }));
    expect(r.grantsDeduction).toBe(43_200_000);     // 432,000
    expect(r.remainingBasket).toBe(54_400_500);     // 544,005
    expect(r.remainingForPension).toBe(34_400_500); // 344,005 (kolzchut typo: 344,055)
    expect(r.possibleMonthlyExempt).toBe(191_114);  // 1,911.14
  });

  it('4: past exempt commutation at face value (no 1.35)', () => {
    const r = calculateFixation(base({ pastExemptCommutations: [{ id: 'c1', amount: 10_000_000, date: '2015-01-01' }] }));
    expect(r.remainingBasket).toBe(87_600_500);     // 876,005
    expect(r.possibleMonthlyExempt).toBe(486_669);  // 4,866.69
  });

  it('5: small pension → unused exemption warning', () => {
    const r = calculateFixation(base({ monthlyPension: 300_000 }));
    expect(r.monthlyExempt).toBe(300_000);
    expect(r.unusedMonthlyExemption).toBe(242_225); // 2,422.25 wasted every month
    expect(r.warnings.some((w) => w.includes('לא מנוצלים'))).toBe(true);
  });

  it('6: deductions exceed basket → remaining 0, never negative', () => {
    const r = calculateFixation(base({ grants: [grant(800_000, 20)] }));
    expect(r.remainingBasket).toBe(0);
    expect(r.possibleMonthlyExempt).toBe(0);
  });

  it('grants older than 32 years and continuity grants are not deducted', () => {
    const r = calculateFixation(base({
      grants: [
        { ...grant(300_000, 10), id: 'old', paidOn: '1990-01-01' },
        { ...grant(300_000, 10), id: 'rezef', treatment: 'continuity_severance' },
      ],
    }));
    expect(r.grantsDeduction).toBe(0);
  });

  it('basket uses the ELIGIBILITY year parameters (2024: 882,648)', () => {
    const r = calculateFixation(base({ eligibilityDate: '2024-07-01' }));
    expect(r.fullBasket).toBe(88_264_800);
  });

  it('every result carries params version and a trace', () => {
    const r = calculateFixation(base());
    expect(r.paramsVersion).toMatch(/^il-/);
    expect(r.trace.length).toBeGreaterThan(2);
  });
});

describe('Frac', () => {
  it('rounds half away from zero', () => {
    expect(new Frac(5n, 2n).round()).toBe(3);
    expect(new Frac(-5n, 2n).round()).toBe(-3);
    expect(Frac.dec('104.3').mul(Frac.int(10)).round()).toBe(1043);
  });
});
