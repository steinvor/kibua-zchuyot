import { useMemo, useState } from 'react';
import type { Agorot, Sex } from '../core/model/types';
import { calculateFixation, type FixationResult } from '../core/engine/fixation';
import { maxDate, retirementDate } from '../core/engine/dates';
import { Disclaimer, Field, FixationSummary, MoneyInput, Notes, Projection, Trace } from '../ui/components';
import { dmy, ils, newId } from '../ui/format';

interface GrantRow { id: string; amount?: Agorot; paidOn: string; years: string }
interface CommRow { id: string; amount?: Agorot; date: string }

export function Calculator() {
  const [birthDate, setBirthDate] = useState('1959-06-15');
  const [sex, setSex] = useState<Sex>('male');
  const [pensionStart, setPensionStart] = useState('2026-07-01');
  const [pension, setPension] = useState<Agorot | undefined>(800_000);
  const [hasGrants, setHasGrants] = useState(false);
  const [grants, setGrants] = useState<GrantRow[]>([{ id: newId('g'), paidOn: '', years: '' }]);
  const [comms, setComms] = useState<CommRow[]>([]);
  const [commNow, setCommNow] = useState<Agorot>(0);

  const ret = useMemo(() => {
    try { return retirementDate(birthDate, sex); } catch { return null; }
  }, [birthDate, sex]);
  const eligibility = ret && pensionStart ? maxDate(ret.date, pensionStart) : null;

  const build = (commutationNow: Agorot): { r: FixationResult | null; error?: string } => {
    if (!eligibility) return { r: null, error: 'יש להזין תאריך לידה ותאריך תחילת קצבה' };
    try {
      const r = calculateFixation({
        eligibilityDate: eligibility,
        grants: hasGrants
          ? grants.filter((g) => g.amount && g.paidOn && Number(g.years) > 0).map((g, i) => ({
              id: `מס' ${i + 1}`, exemptAmount: g.amount!, paidOn: g.paidOn, yearsOfService: Number(g.years), treatment: 'exempt' as const,
            }))
          : [],
        pastExemptCommutations: comms.filter((c) => c.amount && c.date).map((c) => ({ id: c.id, amount: c.amount!, date: c.date })),
        allocation: { commutationNow, toTaxableGrants: 0 },
        monthlyPension: pension,
      });
      return { r };
    } catch (e) {
      return { r: null, error: e instanceof Error ? e.message : String(e) };
    }
  };

  const base = build(0);
  const maxComm = base.r?.remainingBasket ?? 0;
  const comm = Math.min(commNow, maxComm);
  const { r, error } = build(comm);

  // Suggested split: keep exactly enough basket to exempt the whole pension (pension × 180), commute the rest.
  const suggestion = base.r && pension !== undefined && base.r.unusedMonthlyExemption > 0
    ? Math.max(0, base.r.remainingBasket - pension * 180)
    : null;

  const alternatives = base.r ? [0, Math.round(maxComm / 4), Math.round(maxComm / 2), maxComm]
    .filter((v, i, a) => a.indexOf(v) === i)
    .map((v) => ({ v, res: build(v).r })) : [];

  return (
    <div className="container stack">
      <div>
        <h1>מחשבון קיבוע זכויות</h1>
        <p className="muted">כמה מהפנסיה שלכם תהיה פטורה ממס לפי טופס 161ד — חישוב לפי נתוני 2026.</p>
      </div>

      <div className="grid2">
        <div className="stack">
          <div className="card stack">
            <h2>1. פרטים בסיסיים</h2>
            <div className="grid3">
              <Field label="תאריך לידה"><input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></Field>
              <Field label="מין" hint="קובע את גיל הפרישה">
                <select value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
                  <option value="male">גבר</option>
                  <option value="female">אישה</option>
                </select>
              </Field>
            </div>
            <div className="grid3">
              <Field label="תחילת הקצבה" hint="מתי התחילה/תתחיל הפנסיה החודשית">
                <input type="date" value={pensionStart} onChange={(e) => setPensionStart(e.target.value)} />
              </Field>
              <Field label="קצבה חודשית ברוטו (₪)" hint="מכל קרנות הפנסיה יחד">
                <MoneyInput value={pension} onChange={setPension} />
              </Field>
            </div>
            {ret && (
              <div className="note info small">
                גיל פרישה: <bdi>{dmy(ret.date)}</bdi> · יום הזכאות לפטור: <strong><bdi>{dmy(eligibility)}</bdi></strong>
              </div>
            )}
          </div>

          <div className="card stack">
            <h2>2. מענקי פרישה</h2>
            <Field label="קיבלתם מענק פרישה (פיצויים) פטור ממס ב-32 השנים האחרונות?">
              <div className="seg">
                <button type="button" className={hasGrants ? 'on' : ''} onClick={() => setHasGrants(true)}>כן</button>
                <button type="button" className={!hasGrants ? 'on' : ''} onClick={() => setHasGrants(false)}>לא</button>
              </div>
            </Field>
            {hasGrants && (
              <div className="stack">
                <p className="small muted">הסכום הפטור מופיע בטופס 161 שקיבלתם מהמעסיק.</p>
                {grants.map((g, i) => (
                  <div key={g.id} className="grid3">
                    <Field label={`סכום פטור (מענק ${i + 1})`}>
                      <MoneyInput value={g.amount} onChange={(v) => setGrants(grants.map((x) => (x.id === g.id ? { ...x, amount: v } : x)))} />
                    </Field>
                    <Field label="תאריך תשלום">
                      <input type="date" value={g.paidOn} onChange={(e) => setGrants(grants.map((x) => (x.id === g.id ? { ...x, paidOn: e.target.value } : x)))} />
                    </Field>
                    <Field label="שנות עבודה">
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        <input inputMode="decimal" value={g.years} onChange={(e) => setGrants(grants.map((x) => (x.id === g.id ? { ...x, years: e.target.value } : x)))} />
                        {grants.length > 1 && <button type="button" className="danger" aria-label="מחיקה" onClick={() => setGrants(grants.filter((x) => x.id !== g.id))}>✕</button>}
                      </div>
                    </Field>
                  </div>
                ))}
                <button type="button" onClick={() => setGrants([...grants, { id: newId('g'), paidOn: '', years: '' }])}>+ מענק נוסף</button>
              </div>
            )}
          </div>

          <details className="card">
            <summary>3. מתקדם: היוונים קודמים והיוון עכשיו</summary>
            <div className="stack" style={{ marginTop: '0.75rem' }}>
              <p className="small muted">היוון פטור שכבר נלקח בעבר מופחת מהסל בסכומו המלא.</p>
              {comms.map((c) => (
                <div key={c.id} className="grid3">
                  <Field label="סכום היוון פטור קודם"><MoneyInput value={c.amount} onChange={(v) => setComms(comms.map((x) => (x.id === c.id ? { ...x, amount: v } : x)))} /></Field>
                  <Field label="תאריך">
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <input type="date" value={c.date} onChange={(e) => setComms(comms.map((x) => (x.id === c.id ? { ...x, date: e.target.value } : x)))} />
                      <button type="button" className="danger" aria-label="מחיקה" onClick={() => setComms(comms.filter((x) => x.id !== c.id))}>✕</button>
                    </div>
                  </Field>
                </div>
              ))}
              <button type="button" onClick={() => setComms([...comms, { id: newId('h'), date: '' }])}>+ היוון קודם</button>
              {base.r && (
                <Field label={`היוון פטור עכשיו: ${ils(comm)}`} hint={`עד ${ils(maxComm)} — סכום חד-פעמי פטור במקום חלק מהפטור החודשי`}>
                  <input type="range" min={0} max={maxComm} step={100_000} value={comm} onChange={(e) => setCommNow(Number(e.target.value))} />
                </Field>
              )}
              {suggestion !== null && suggestion > 0 && (
                <div className="note info small">
                  הקצבה נמוכה מהפטור האפשרי. אפשר להוון עד <strong><bdi>{ils(suggestion)}</bdi></strong> פטור ממס בלי להקטין את הפטור החודשי.{' '}
                  <button type="button" className="link" onClick={() => setCommNow(suggestion)}>החל</button>
                </div>
              )}
            </div>
          </details>
        </div>

        <div className="stack">
          {error && <div className="note bad">{error}</div>}
          {r && (
            <>
              <FixationSummary r={r} monthlyPension={pension} />
              <Notes warnings={r.warnings} unverified={r.unverifiedParams} />
              {alternatives.length > 1 && (
                <div className="card">
                  <h3>השוואת חלופות היוון</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th className="num">היוון פטור עכשיו</th><th className="num">פטור חודשי</th><th className="num">פטור ב-20 שנה</th></tr></thead>
                      <tbody>
                        {alternatives.map(({ v, res }) => (
                          <tr key={v} className="clickable" onClick={() => setCommNow(v)}>
                            <td className="num">{ils(v)}</td>
                            <td className="num">{ils(res?.monthlyExempt ?? res?.possibleMonthlyExempt)}</td>
                            <td className="num">{ils((res?.monthlyExempt ?? res?.possibleMonthlyExempt ?? 0) * 12 * 20 + v)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="small muted">"פטור ב-20 שנה" = היוון + פטור חודשי × 240, לפי שיעורי שנת הזכאות. לא כולל ערך הזמן של הכסף ושינויי שיעור.</p>
                </div>
              )}
              <Projection r={r} monthlyPension={pension} />
              <Trace r={r} />
              <button className="no-print" onClick={() => window.print()}>הדפסה / PDF</button>
            </>
          )}
        </div>
      </div>
      <Disclaimer />
    </div>
  );
}
