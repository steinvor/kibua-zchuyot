import { useMemo, useState } from 'react';
import type {
  ClientFile, Commutation, Employment, FixationCase, FixationScenario, FixationStatus, Grant, GrantTreatment,
  IncomeLine, IncomeSourceType, MaritalStatus, PensionPayer, PensionPayerType, RightsItem, Sex, TaxYearRecord,
  TaxYearReviewStatus, WorkStatus,
} from '../core/model/types';
import { runRules, reconcile, summarizeTaxYears, type RunResult } from '../core/engine/rules/run';
import { calculateFixation, FIXATION_ENGINE_VERSION, type FixationInput, type FixationResult } from '../core/engine/fixation';
import { monthKey } from '../core/engine/dates';
import { PARAMS_VERSION } from '../core/params/il-pension';
import {
  deleteClient, emptyTaxYear, getDB, OFFICE_ID, row, saveScenario, setRights, updateClient, updateRightsItem, useDB, USER_ID,
} from '../store';
import { Disclaimer, Field, FixationSummary, MoneyInput, Notes, Projection, Trace, TriState } from '../ui/components';
import { dmy, ils, ils0, newId, nowStamp, todayISO } from '../ui/format';
import {
  DOMAIN, FIXATION_STATUS, GRANT_TREATMENT, MARITAL, PAYER_TYPE, REVIEW_STATUS, RULE_STATUS, WORK_STATUS,
} from '../ui/labels';
import { go } from '../router';

const TABS: [string, string][] = [
  ['overview', 'סקירה'],
  ['details', 'פרטים'],
  ['pensions', 'קצבאות ומענקים'],
  ['taxyears', 'שנות מס'],
  ['fixation', 'טופס 161ד'],
  ['rights', 'מיצוי זכויות'],
];

export function ClientFilePage({ id, tab }: { id: string; tab: string }) {
  const db = useDB();
  const file = db.clients.find((f) => f.client.id === id);
  const run = useMemo<{ run?: RunResult; error?: string }>(() => {
    if (!file) return {};
    try { return { run: runRules(file, todayISO()) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  }, [file]);

  if (!file) return <div className="container"><p>הלקוח לא נמצא. <a href="#/clients">חזרה לרשימה</a></p></div>;
  const update = (fn: (f: ClientFile) => ClientFile) => updateClient(id, fn);

  return (
    <div className="container">
      <div className="row" style={{ marginBottom: '0.75rem' }}>
        <div>
          <a href="#/clients" className="small no-print">→ כל הלקוחות</a>
          <h1>{file.client.firstName} {file.client.lastName}</h1>
          {run.run && (
            <div className="row small muted">
              <span>גיל {run.run.derived.age.years}</span>
              <span>·</span>
              <span>161ד: <span className={`badge ${FIXATION_STATUS[run.run.derived.computedFixationStatus].tone}`}>{FIXATION_STATUS[run.run.derived.computedFixationStatus].he}</span></span>
            </div>
          )}
        </div>
      </div>
      <nav className="tabs">
        {TABS.map(([k, he]) => <a key={k} href={`#/clients/${id}/${k}`} className={tab === k ? 'active' : ''}>{he}</a>)}
      </nav>
      {run.error && <div className="note bad">שגיאה בהרצת המנוע: {run.error}</div>}
      {tab === 'overview' && <Overview file={file} run={run.run} />}
      {tab === 'details' && <Details file={file} update={update} />}
      {tab === 'pensions' && <Pensions file={file} update={update} />}
      {tab === 'taxyears' && <TaxYears file={file} run={run.run} update={update} />}
      {tab === 'fixation' && <Fixation file={file} run={run.run} update={update} />}
      {tab === 'rights' && <Rights file={file} run={run.run} />}
      <Disclaimer />
    </div>
  );
}

type Upd = (fn: (f: ClientFile) => ClientFile) => void;

// ---------------------------------------------------------------------------
function Overview({ file, run }: { file: ClientFile; run?: RunResult }) {
  const db = useDB();
  if (!run) return null;
  const d = run.derived;
  const actionable = run.outcomes.filter((o) => ['eligible', 'possibly_eligible', 'missing_data', 'out_of_scope'].includes(o.status));
  const audit = db.audit.filter((a) => a.clientId === file.client.id).slice(-8).reverse();
  return (
    <div className="stack">
      <div className="grid2">
        <div className="card">
          <h2>עובדות מחושבות</h2>
          <div className="kv">
            <span>גיל פרישה</span><span className="v">{dmy(d.retirementDate)}</span>
            <span>תחילת קצבה מזכה</span><span className="v">{dmy(d.qualifyingPensionStart)}</span>
            <span>יום הזכאות לפטור</span><span className="v">{dmy(d.eligibilityDate)}</span>
            <span>קצבה מזכה חודשית</span><span className="v">{ils(d.totalQualifyingMonthlyPension)}</span>
            <span>גיל 70 (ללא מבחן הכנסות)</span><span className="v">{dmy(d.absoluteAgeDate)}</span>
            {d.baselineFixation && (<><span>פטור חודשי אפשרי (הכל לקצבה)</span><span className="v">{ils(d.baselineFixation.monthlyExempt ?? d.baselineFixation.possibleMonthlyExempt)}</span></>)}
          </div>
          {d.baselineFixationError && <div className="note warn small" style={{ marginTop: '0.5rem' }}>{d.baselineFixationError}</div>}
        </div>
        <div className="card">
          <h2>החזרי מס — חלון 6 השנים</h2>
          <TaxYearMini run={run} file={file} />
        </div>
      </div>
      <div className="card">
        <div className="row"><h2>מה לעשות עכשיו</h2><div className="spacer" /><a className="btn" href={`#/clients/${file.client.id}/rights`}>לכל הזכויות</a></div>
        {actionable.length === 0 ? <p className="muted">אין פעולות פתוחות.</p> : actionable.slice(0, 5).map((o) => <OutcomeCard key={o.key} o={o} compact />)}
      </div>
      <details className="card small">
        <summary>יומן פעולות</summary>
        <table><tbody>{audit.map((a) => <tr key={a.id}><td>{new Date(a.at).toLocaleString('he-IL')}</td><td>{a.action}</td><td>{a.entity}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

function TaxYearMini({ run, file }: { run: RunResult; file: ClientFile }) {
  const ys = summarizeTaxYears(run, file);
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>שנה</th><th>מועד אחרון</th><th className="num">החזר משוער</th><th /></tr></thead>
        <tbody>
          {ys.map((y) => (
            <tr key={y.year}>
              <td>{y.year}</td>
              <td>{dmy(y.deadline)} {y.daysToDeadline <= 90 && <span className="badge b-bad">{y.daysToDeadline} ימים</span>}</td>
              <td className="num">{y.estimatedMax > 0 ? `${ils0(y.estimatedMin)}–${ils0(y.estimatedMax)}` : y.hasUnestimatedSignals ? 'לבדיקה' : '—'}</td>
              <td>{y.hasDownsideRisk && <span className="badge b-warn">סיכון לחוב</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Details({ file, update }: { file: ClientFile; update: Upd }) {
  const c = file.client;
  const ni = file.nationalInsurance;
  const cp = file.creditPointFacts ?? { clientId: c.id };
  const spouse = file.family.find((m) => m.relation === 'spouse');
  const setC = (patch: Partial<typeof c>) => update((f) => ({ ...f, client: { ...f.client, ...patch } }));
  const setNI = (patch: Partial<NonNullable<typeof ni>>) => update((f) => ({ ...f, nationalInsurance: f.nationalInsurance ? { ...f.nationalInsurance, ...patch, updatedAt: nowStamp() } : f.nationalInsurance }));
  const setCP = (patch: Partial<typeof cp>) => update((f) => ({ ...f, creditPointFacts: { ...(f.creditPointFacts ?? { clientId: c.id }), ...patch } }));
  const triYesNo = (v: unknown) => (v === undefined ? null : v === null ? false : true);

  return (
    <div className="stack">
      <div className="card stack">
        <h2>פרטים אישיים</h2>
        <div className="grid3">
          <Field label="שם פרטי"><input value={c.firstName} onChange={(e) => setC({ firstName: e.target.value })} /></Field>
          <Field label="שם משפחה"><input value={c.lastName} onChange={(e) => setC({ lastName: e.target.value })} /></Field>
          <Field label="תאריך לידה"><input type="date" value={c.birthDate} onChange={(e) => setC({ birthDate: e.target.value })} /></Field>
          <Field label="מין"><select value={c.sex} onChange={(e) => setC({ sex: e.target.value as Sex })}><option value="male">גבר</option><option value="female">אישה</option></select></Field>
          <Field label="מצב משפחתי">
            <select value={c.maritalStatus} onChange={(e) => setC({ maritalStatus: e.target.value as MaritalStatus })}>
              {Object.entries(MARITAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="טלפון"><input type="tel" value={c.phone ?? ''} onChange={(e) => setC({ phone: e.target.value || undefined })} /></Field>
          <Field label="פקיד שומה"><input value={c.assessingOffice ?? ''} onChange={(e) => setC({ assessingOffice: e.target.value || undefined })} /></Field>
          <Field label="תאריך עלייה" hint="אם רלוונטי"><input type="date" value={c.immigrationDate ?? ''} onChange={(e) => setC({ immigrationDate: e.target.value || undefined })} /></Field>
        </div>
      </div>

      <div className="card stack">
        <h2>נקודות זיכוי</h2>
        <p className="small muted">"לא ידוע" נשאר לא ידוע — המנוע יבקש את הנתון ולא יניח "לא".</p>
        <div className="grid2">
          <Field label="תואר אקדמי">
            <TriState value={triYesNo(cp.academicDegree)} onChange={(v) => setCP({ academicDegree: v === true ? { type: 'BA', completedOn: '2000-01-01' } : v === false ? null : undefined })} />
          </Field>
          <Field label="חייל/ת משוחרר/ת">
            <TriState value={triYesNo(cp.dischargedSoldier)} onChange={(v) => setCP({ dischargedSoldier: v === true ? { releasedOn: '1980-01-01' } : v === false ? null : undefined })} />
          </Field>
          <Field label="תומך/ת בקרוב עם מוגבלות">
            <TriState value={cp.supportsDisabledRelative} onChange={(v) => setCP({ supportsDisabledRelative: v })} />
          </Field>
        </div>
      </div>

      {ni && (
        <div className="card stack">
          <h2>ביטוח לאומי</h2>
          <div className="grid3">
            <Field label="חודשי ביטוח (סה״כ)" hint="מדוח תקופות ביטוח"><input inputMode="numeric" value={ni.insuredMonthsTotal ?? ''} onChange={(e) => setNI({ insuredMonthsTotal: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label="חודשי ביטוח ב-10 שנים אחרונות"><input inputMode="numeric" value={ni.insuredMonthsLast10Years ?? ''} onChange={(e) => setNI({ insuredMonthsLast10Years: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label="הכנסה חודשית מעבודה (₪)"><MoneyInput value={ni.currentMonthlyEarnedIncome ?? undefined} onChange={(v) => setNI({ currentMonthlyEarnedIncome: v ?? null })} /></Field>
            <Field label="תביעת קצבת זקנה">
              <select value={ni.oldAgeClaim.status} onChange={(e) => setNI({ oldAgeClaim: { ...ni.oldAgeClaim, status: e.target.value as typeof ni.oldAgeClaim.status } })}>
                <option value="not_claimed">לא הוגשה</option>
                <option value="claimed">הוגשה</option>
                <option value="receiving">מקבל/ת</option>
                <option value="rejected">נדחתה</option>
                <option value="deferred_by_choice">נדחתה בבחירה</option>
              </select>
            </Field>
            <Field label="תחילת תשלום"><input type="date" value={ni.oldAgeClaim.paymentStartDate ?? ''} onChange={(e) => setNI({ oldAgeClaim: { ...ni.oldAgeClaim, paymentStartDate: e.target.value || undefined } })} /></Field>
            <Field label="סכום חודשי (₪)"><MoneyInput value={ni.oldAgeClaim.monthlyAmount} onChange={(v) => setNI({ oldAgeClaim: { ...ni.oldAgeClaim, monthlyAmount: v } })} /></Field>
          </div>
          <div className="grid2">
            <Field label="מקבל/ת השלמת הכנסה"><TriState value={ni.receivesIncomeSupplement} onChange={(v) => setNI({ receivesIncomeSupplement: v })} /></Field>
            <Field label="זקוק/ה לעזרה בפעולות יומיום"><TriState value={ni.needsHelpWithDailyActivities} onChange={(v) => setNI({ needsHelpWithDailyActivities: v })} /></Field>
          </div>
        </div>
      )}

      <div className="card stack">
        <h2>בן/בת זוג</h2>
        {spouse ? (
          <div className="grid3">
            <Field label="תאריך לידה"><input type="date" value={spouse.birthDate ?? ''} onChange={(e) => update((f) => ({ ...f, family: f.family.map((m) => (m.id === spouse.id ? { ...m, birthDate: e.target.value || undefined } : m)) }))} /></Field>
            <Field label="הכנסה חודשית (₪)"><MoneyInput value={spouse.monthlyIncome} onChange={(v) => update((f) => ({ ...f, family: f.family.map((m) => (m.id === spouse.id ? { ...m, monthlyIncome: v } : m)) }))} /></Field>
            <Field label="מקבל/ת קצבת זקנה בעצמו/ה">
              <TriState value={spouse.receivesOwnOldAgePension} onChange={(v) => update((f) => ({ ...f, family: f.family.map((m) => (m.id === spouse.id ? { ...m, receivesOwnOldAgePension: v ?? undefined } : m)) }))} />
            </Field>
            <div><button className="danger" onClick={() => update((f) => ({ ...f, family: f.family.filter((m) => m.id !== spouse.id) }))}>הסרה</button></div>
          </div>
        ) : (
          <button onClick={() => update((f) => ({ ...f, family: [...f.family, { ...row(), id: newId('f'), clientId: c.id, relation: 'spouse' }] }))}>+ הוספת בן/בת זוג</button>
        )}
      </div>

      <div className="card row">
        <span className="muted small">מחיקת התיק מוחקת את כל נתוני הלקוח מהדפדפן.</span>
        <div className="spacer" />
        <button className="danger" onClick={() => { if (confirm(`למחוק את התיק של ${c.firstName} ${c.lastName}? אי אפשר לשחזר בלי גיבוי.`)) { deleteClient(c.id); go('/clients'); } }}>מחיקת תיק</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Pensions({ file, update }: { file: ClientFile; update: Upd }) {
  const cid = file.client.id;
  const setList = <K extends 'employments' | 'grants' | 'pensionPayers' | 'commutations'>(k: K, list: ClientFile[K]) => update((f) => ({ ...f, [k]: list }));
  const patch = <K extends 'employments' | 'grants' | 'pensionPayers' | 'commutations'>(k: K, id: string, p: Partial<ClientFile[K][number]>) =>
    update((f) => ({ ...f, [k]: (f[k] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...p, updatedAt: nowStamp() } : x)) }));

  return (
    <div className="stack">
      <div className="card">
        <div className="row"><h2>קצבאות (משלמי קצבה)</h2><div className="spacer" />
          <button onClick={() => setList('pensionPayers', [...file.pensionPayers, { ...row(), id: newId('p'), clientId: cid, name: '', type: 'pension_fund', isQualifyingPension: true, startDate: todayISO(), monthlyGross: 0 } as PensionPayer])}>+ קצבה</button>
        </div>
        {file.pensionPayers.length === 0 ? <p className="muted">לא הוזנו קצבאות.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>משלם</th><th>סוג</th><th>קצבה מזכה</th><th>תחילה</th><th className="num">ברוטו חודשי</th><th>תיק ניכויים</th><th /></tr></thead>
            <tbody>{file.pensionPayers.map((p) => (
              <tr key={p.id}>
                <td><input value={p.name} onChange={(e) => patch('pensionPayers', p.id, { name: e.target.value })} /></td>
                <td><select value={p.type} onChange={(e) => patch('pensionPayers', p.id, { type: e.target.value as PensionPayerType })}>{Object.entries(PAYER_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                <td><select value={p.isQualifyingPension === null ? 'null' : String(p.isQualifyingPension)} onChange={(e) => patch('pensionPayers', p.id, { isQualifyingPension: e.target.value === 'null' ? null : e.target.value === 'true' })}><option value="true">כן</option><option value="false">לא</option><option value="null">לבדיקה</option></select></td>
                <td><input type="date" value={p.startDate} onChange={(e) => patch('pensionPayers', p.id, { startDate: e.target.value })} /></td>
                <td style={{ minWidth: 120 }}><MoneyInput value={p.monthlyGross} onChange={(v) => patch('pensionPayers', p.id, { monthlyGross: v ?? 0 })} /></td>
                <td><input value={p.deductionsFileNo ?? ''} onChange={(e) => patch('pensionPayers', p.id, { deductionsFileNo: e.target.value || undefined })} /></td>
                <td><button className="danger" aria-label="מחיקה" onClick={() => setList('pensionPayers', file.pensionPayers.filter((x) => x.id !== p.id))}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <div className="row"><h2>תקופות עבודה</h2><div className="spacer" />
          <button onClick={() => setList('employments', [...file.employments, { ...row(), id: newId('e'), clientId: cid, employerName: '', from: '', isSalariedInIsrael: true } as Employment])}>+ מעסיק</button>
        </div>
        {file.employments.length === 0 ? <p className="muted">לא הוזנו תקופות עבודה.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>מעסיק</th><th>מ-</th><th>עד</th><th>שכיר בישראל</th><th /></tr></thead>
            <tbody>{file.employments.map((e) => (
              <tr key={e.id}>
                <td><input value={e.employerName} onChange={(ev) => patch('employments', e.id, { employerName: ev.target.value })} /></td>
                <td><input type="date" value={e.from} onChange={(ev) => patch('employments', e.id, { from: ev.target.value })} /></td>
                <td><input type="date" value={e.to ?? ''} onChange={(ev) => patch('employments', e.id, { to: ev.target.value || undefined })} /></td>
                <td><input type="checkbox" checked={e.isSalariedInIsrael} onChange={(ev) => patch('employments', e.id, { isSalariedInIsrael: ev.target.checked })} /></td>
                <td><button className="danger" aria-label="מחיקה" onClick={() => setList('employments', file.employments.filter((x) => x.id !== e.id))}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <div className="row"><h2>מענקי פרישה</h2><div className="spacer" />
          <button disabled={!file.employments.length} title={file.employments.length ? '' : 'יש להוסיף מעסיק קודם'}
            onClick={() => setList('grants', [...file.grants, { ...row(), id: `מענק-${file.grants.length + 1}`, clientId: cid, employmentId: file.employments[0].id, paidOn: '', grossAmount: 0, exemptAmount: 0, taxableAmount: 0, treatment: 'exempt', yearsOfService: 0 } as Grant])}>+ מענק</button>
        </div>
        <p className="small muted">מענק פטור מופחת מהסל × 1.35, רק בתוך 32 השנים שלפני יום הזכאות. מענק ברצף אינו מופחת.</p>
        {file.grants.length === 0 ? <p className="muted">לא הוזנו מענקים.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>מעסיק</th><th>שולם</th><th>טיפול</th><th className="num">ברוטו</th><th className="num">פטור</th><th>שנות עבודה</th><th>מדד בתשלום</th><th /></tr></thead>
            <tbody>{file.grants.map((g) => (
              <tr key={g.id}>
                <td><select value={g.employmentId} onChange={(e) => patch('grants', g.id, { employmentId: e.target.value })}>{file.employments.map((e) => <option key={e.id} value={e.id}>{e.employerName || '(ללא שם)'}</option>)}</select></td>
                <td><input type="date" value={g.paidOn} onChange={(e) => patch('grants', g.id, { paidOn: e.target.value })} /></td>
                <td><select value={g.treatment} onChange={(e) => patch('grants', g.id, { treatment: e.target.value as GrantTreatment })}>{Object.entries(GRANT_TREATMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                <td style={{ minWidth: 110 }}><MoneyInput value={g.grossAmount} onChange={(v) => patch('grants', g.id, { grossAmount: v ?? 0, taxableAmount: Math.max(0, (v ?? 0) - g.exemptAmount) })} /></td>
                <td style={{ minWidth: 110 }}><MoneyInput value={g.exemptAmount} onChange={(v) => patch('grants', g.id, { exemptAmount: v ?? 0, taxableAmount: Math.max(0, g.grossAmount - (v ?? 0)) })} /></td>
                <td style={{ minWidth: 80 }}><input inputMode="decimal" value={g.yearsOfService || ''} onChange={(e) => patch('grants', g.id, { yearsOfService: Number(e.target.value) || 0 })} /></td>
                <td style={{ minWidth: 80 }}><input inputMode="decimal" value={g.cpiAtPayment ?? ''} onChange={(e) => patch('grants', g.id, { cpiAtPayment: e.target.value ? Number(e.target.value) : undefined })} /></td>
                <td><button className="danger" aria-label="מחיקה" onClick={() => setList('grants', file.grants.filter((x) => x.id !== g.id))}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="row small" style={{ marginTop: '0.5rem' }}>
          <span className="muted">מדד ביום הזכאות (להצמדת המענקים):</span>
          <CpiAtEligibility file={file} update={update} />
        </div>
      </div>

      <div className="card">
        <div className="row"><h2>היוונים</h2><div className="spacer" />
          <button disabled={!file.pensionPayers.length} onClick={() => setList('commutations', [...file.commutations, { ...row(), id: newId('h'), clientId: cid, payerId: file.pensionPayers[0].id, date: '', amount: 0, wasExempt: true } as Commutation])}>+ היוון</button>
        </div>
        {file.commutations.length === 0 ? <p className="muted">לא הוזנו היוונים.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>משלם</th><th>תאריך</th><th className="num">סכום</th><th>פטור</th><th /></tr></thead>
            <tbody>{file.commutations.map((x) => (
              <tr key={x.id}>
                <td><select value={x.payerId} onChange={(e) => patch('commutations', x.id, { payerId: e.target.value })}>{file.pensionPayers.map((p) => <option key={p.id} value={p.id}>{p.name || '(ללא שם)'}</option>)}</select></td>
                <td><input type="date" value={x.date} onChange={(e) => patch('commutations', x.id, { date: e.target.value })} /></td>
                <td style={{ minWidth: 120 }}><MoneyInput value={x.amount} onChange={(v) => patch('commutations', x.id, { amount: v ?? 0 })} /></td>
                <td><input type="checkbox" checked={x.wasExempt} onChange={(e) => patch('commutations', x.id, { wasExempt: e.target.checked })} /></td>
                <td><button className="danger" aria-label="מחיקה" onClick={() => setList('commutations', file.commutations.filter((c) => c.id !== x.id))}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

function CpiAtEligibility({ file, update }: { file: ClientFile; update: Upd }) {
  let elig: string | null = null;
  try { elig = runRules(file, todayISO()).derived.eligibilityDate; } catch { /* ignore */ }
  if (!elig) return <span className="muted">— (אין יום זכאות עדיין)</span>;
  const k = monthKey(elig);
  return (
    <input style={{ maxWidth: 120 }} inputMode="decimal" placeholder={k} value={file.cpiByMonth?.[k] ?? ''}
      onChange={(e) => update((f) => ({ ...f, cpiByMonth: { ...(f.cpiByMonth ?? {}), [k]: Number(e.target.value) || 0 } }))} />
  );
}

// ---------------------------------------------------------------------------
function TaxYears({ file, run, update }: { file: ClientFile; run?: RunResult; update: Upd }) {
  const summaries = run ? summarizeTaxYears(run, file) : [];
  const years = run ? run.derived.refundWindow.map((w) => w.year) : [];
  const recFor = (y: number) => file.taxYears.find((t) => t.taxYear === y);
  const patchYear = (y: number, p: Partial<TaxYearRecord>) => update((f) => {
    const exists = f.taxYears.some((t) => t.taxYear === y);
    const list = exists ? f.taxYears : [...f.taxYears, emptyTaxYear(f.client.id, y)];
    return { ...f, taxYears: list.map((t) => (t.taxYear === y ? { ...t, ...p, updatedAt: nowStamp() } : t)) };
  });

  return (
    <div className="stack">
      <p className="muted">אפשר לבקש החזר מס עד 31 בדצמבר, 6 שנים אחרי שנת המס. שנים שמועדן מתקרב מסומנות באדום.</p>
      {years.map((y) => {
        const rec = recFor(y);
        const s = summaries.find((x) => x.year === y);
        const lines = rec?.incomeLines ?? [];
        const setLines = (l: IncomeLine[]) => patchYear(y, { incomeLines: l });
        return (
          <details key={y} className="card" open={y === years[years.length - 1]}>
            <summary>
              <span>שנת מס {y}</span>{' '}
              {s && <span className={`badge ${s.daysToDeadline <= 90 ? 'b-bad' : 'b-info'}`}>מועד אחרון {dmy(s.deadline)}</span>}{' '}
              {s && s.estimatedMax > 0 && <span className="badge b-good">החזר משוער {ils0(s.estimatedMin)}–{ils0(s.estimatedMax)}</span>}{' '}
              {s?.hasDownsideRisk && <span className="badge b-warn">סיכון לחוב מס</span>}
            </summary>
            <div className="stack" style={{ marginTop: '0.75rem' }}>
              <div className="grid3">
                <Field label="הוגש דוח שנתי"><TriState value={rec?.annualReturnFiled} onChange={(v) => patchYear(y, { annualReturnFiled: v })} /></Field>
                <Field label="בוצע תיאום מס"><TriState value={rec?.taxCoordinationDone} onChange={(v) => patchYear(y, { taxCoordinationDone: v })} /></Field>
                <Field label="שלמות נתונים">
                  <select value={rec?.dataCompleteness ?? 'none'} onChange={(e) => patchYear(y, { dataCompleteness: e.target.value as TaxYearRecord['dataCompleteness'] })}>
                    <option value="none">אין טפסי 106</option><option value="partial">חלקי</option><option value="complete">כל טפסי 106 התקבלו</option>
                  </select>
                </Field>
                <Field label="סטטוס טיפול">
                  <select value={rec?.review.status ?? 'not_started'} onChange={(e) => patchYear(y, { review: { ...(rec?.review ?? { status: 'not_started' }), status: e.target.value as TaxYearReviewStatus } })}>
                    {Object.entries(REVIEW_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
              </div>
              <div>
                <div className="row"><h3>הכנסות (לפי טופסי 106)</h3><div className="spacer" />
                  <button onClick={() => setLines([...lines, { id: newId('l'), sourceType: 'pension', payerName: '', months: 12, gross: 0, taxWithheld: 0 }])}>+ שורה</button>
                </div>
                {lines.length > 0 && (
                  <div className="table-wrap"><table>
                    <thead><tr><th>סוג</th><th>משלם</th><th>חודשים</th><th className="num">ברוטו</th><th className="num">מס שנוכה</th><th>נק' זיכוי</th><th className="num">פטור 9א שהוחל</th><th /></tr></thead>
                    <tbody>{lines.map((l) => {
                      const pl = (p: Partial<IncomeLine>) => setLines(lines.map((x) => (x.id === l.id ? { ...x, ...p } : x)));
                      return (
                        <tr key={l.id}>
                          <td><select value={l.sourceType} onChange={(e) => pl({ sourceType: e.target.value as IncomeSourceType })}>
                            <option value="salary">משכורת</option><option value="pension">קצבה</option><option value="national_insurance">ביטוח לאומי</option><option value="grant">מענק</option><option value="capital">הון</option><option value="rent">שכירות</option><option value="self_employed">עצמאי</option><option value="other">אחר</option>
                          </select></td>
                          <td><input value={l.payerName} onChange={(e) => pl({ payerName: e.target.value })} /></td>
                          <td style={{ minWidth: 60 }}><input inputMode="numeric" value={l.months} onChange={(e) => pl({ months: Number(e.target.value) || 0 })} /></td>
                          <td style={{ minWidth: 110 }}><MoneyInput value={l.gross} onChange={(v) => pl({ gross: v ?? 0 })} /></td>
                          <td style={{ minWidth: 110 }}><MoneyInput value={l.taxWithheld} onChange={(v) => pl({ taxWithheld: v ?? 0 })} /></td>
                          <td style={{ minWidth: 60 }}><input inputMode="decimal" value={l.creditPointsApplied ?? ''} onChange={(e) => pl({ creditPointsApplied: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
                          <td style={{ minWidth: 110 }}><MoneyInput value={l.exemption9AApplied} onChange={(v) => pl({ exemption9AApplied: v })} /></td>
                          <td><button className="danger" aria-label="מחיקה" onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>✕</button></td>
                        </tr>
                      );
                    })}</tbody>
                  </table></div>
                )}
              </div>
              {s && s.signals.length > 0 && (
                <div className="note info small">
                  <strong>ממצאי המנוע:</strong>
                  <ul>{s.signals.map((g, i) => <li key={i}><span className={`badge ${RULE_STATUS[g.status].tone}`}>{RULE_STATUS[g.status].he}</span> {g.titleHe}</li>)}</ul>
                  {s.missing.length > 0 && <p style={{ marginTop: '0.4rem' }}>חסר: {s.missing.join(' · ')}</p>}
                </div>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
function buildInput(file: ClientFile, eligibilityDate: string, commutationNow: number, monthlyPension?: number): FixationInput {
  return {
    eligibilityDate,
    cpiAtEligibility: file.cpiByMonth?.[monthKey(eligibilityDate)] || undefined,
    grants: file.grants.map((g) => ({ id: g.id, exemptAmount: g.exemptAmount, paidOn: g.paidOn, yearsOfService: g.yearsOfService, yearsInWindow: g.yearsInWindow, cpiAtPayment: g.cpiAtPayment, treatment: g.treatment })),
    pastExemptCommutations: file.commutations.filter((x) => x.wasExempt && x.underFixationCaseId !== file.fixationCase?.id).map((x) => ({ id: x.id, amount: x.amount, date: x.date })),
    allocation: { commutationNow, toTaxableGrants: 0 },
    monthlyPension: monthlyPension || undefined,
  };
}

function Fixation({ file, run, update }: { file: ClientFile; run?: RunResult; update: Upd }) {
  const db = useDB();
  const cid = file.client.id;
  const caseId = `${cid}:fc`;
  const fc = file.fixationCase;
  const [comm, setComm] = useState(0);
  const [label, setLabel] = useState('');
  const d = run?.derived;

  const ensureCase = (p: Partial<FixationCase>) => update((f) => {
    const base: FixationCase = f.fixationCase ?? { ...row(), id: caseId, clientId: cid, status: 'scenarios_in_progress', statusHistory: [] };
    const next = { ...base, ...p, updatedAt: nowStamp() };
    if (p.status && p.status !== base.status) next.statusHistory = [...base.statusHistory, { from: base.status, to: p.status, at: nowStamp(), byUserId: USER_ID }];
    return { ...f, fixationCase: next };
  });

  if (!d?.eligibilityDate) {
    return <div className="card">אין יום זכאות עדיין — יש להזין קצבה מזכה בלשונית "קצבאות ומענקים".</div>;
  }
  let r: FixationResult | null = null;
  let err: string | null = null;
  try { r = calculateFixation(buildInput(file, d.eligibilityDate, comm, d.totalQualifyingMonthlyPension)); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  const max = d.baselineFixation?.remainingBasket ?? 0;
  const scenarios = db.scenarios.filter((s) => s.fixationCaseId === caseId);
  const selected = scenarios.find((s) => s.id === fc?.selectedScenarioId);

  const save = () => {
    if (!r) return;
    const s: FixationScenario = {
      id: newId('s'), officeId: OFFICE_ID, fixationCaseId: caseId,
      label: label || (comm ? `היוון ${ils0(comm)}` : 'הכל לקצבה'),
      paramsVersion: PARAMS_VERSION, engineVersion: FIXATION_ENGINE_VERSION,
      inputSnapshot: buildInput(file, d.eligibilityDate!, comm, d.totalQualifyingMonthlyPension),
      allocation: { commutationNow: r.commutationNow, toTaxableGrants: 0 },
      result: r, createdBy: USER_ID, createdAt: nowStamp(),
    };
    saveScenario(s, cid);
    if (!fc) ensureCase({});
    setLabel('');
  };

  return (
    <div className="stack">
      <div className="card stack no-print">
        <h2>סטטוס התיק</h2>
        <div className="row small">
          <span>מה המנוע מסיק מהעובדות:</span>
          <span className={`badge ${FIXATION_STATUS[d.computedFixationStatus].tone}`}>{FIXATION_STATUS[d.computedFixationStatus].he}</span>
        </div>
        <div className="grid3">
          <Field label="סטטוס שנרשם במשרד">
            <select value={fc?.status ?? ''} onChange={(e) => ensureCase({ status: e.target.value as FixationStatus })}>
              {!fc && <option value="">— לא נפתח תיק —</option>}
              {Object.entries(FIXATION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.he}</option>)}
            </select>
          </Field>
          <Field label="תאריך הגשה"><input type="date" value={fc?.filed?.at ?? ''} onChange={(e) => ensureCase({ filed: e.target.value ? { at: e.target.value, channel: fc?.filed?.channel ?? 'personal_area' } : undefined })} /></Field>
          <Field label="תשלום פטור ראשון" hint="מתחיל את חלון הנעילה של בחירת ההיוון"><input type="date" value={fc?.firstExemptPaymentDate ?? ''} onChange={(e) => ensureCase({ firstExemptPaymentDate: e.target.value || undefined })} /></Field>
        </div>
      </div>

      <div className="grid2">
        <div className="card stack no-print">
          <h2>בניית תרחיש</h2>
          <p className="small muted">יום זכאות {dmy(d.eligibilityDate)} · קצבה מזכה {ils(d.totalQualifyingMonthlyPension)}</p>
          <Field label={`היוון פטור עכשיו: ${ils(Math.min(comm, max))}`} hint={`עד ${ils(max)}`}>
            <input type="range" min={0} max={max} step={100_000} value={Math.min(comm, max)} onChange={(e) => setComm(Number(e.target.value))} />
          </Field>
          <Field label="או סכום מדויק (₪)"><MoneyInput value={comm} onChange={(v) => setComm(v ?? 0)} /></Field>
          <Field label="שם לתרחיש"><input value={label} placeholder={comm ? `היוון ${ils0(comm)}` : 'הכל לקצבה'} onChange={(e) => setLabel(e.target.value)} /></Field>
          <button className="primary" onClick={save} disabled={!r}>שמירת תרחיש</button>
          <p className="small muted">תרחיש שנשמר לא משתנה — שינוי יוצר תרחיש חדש, כך שתמיד אפשר להראות מה הומלץ ולמה.</p>
        </div>
        <div className="stack">
          {err && <div className="note bad">{err}</div>}
          {r && <><FixationSummary r={r} monthlyPension={d.totalQualifyingMonthlyPension || undefined} /><Notes warnings={r.warnings} unverified={r.unverifiedParams} /></>}
        </div>
      </div>

      {scenarios.length > 0 && (
        <div className="card no-print">
          <h2>תרחישים שמורים</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>שם</th><th>נוצר</th><th className="num">היוון</th><th className="num">פטור חודשי</th><th>פרמטרים</th><th /></tr></thead>
            <tbody>{scenarios.map((s) => {
              const res = s.result as FixationResult;
              return (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td className="small">{new Date(s.createdAt).toLocaleString('he-IL')}</td>
                  <td className="num">{ils(res.commutationNow)}</td>
                  <td className="num">{ils(res.monthlyExempt ?? res.possibleMonthlyExempt)}</td>
                  <td className="small">{s.paramsVersion}</td>
                  <td>{fc?.selectedScenarioId === s.id ? <span className="badge b-good">מומלץ</span> : <button onClick={() => ensureCase({ selectedScenarioId: s.id, paramsVersion: s.paramsVersion, eligibilityDate: d.eligibilityDate!, status: fc?.status === 'scenarios_in_progress' || !fc ? 'awaiting_signoff' : fc.status })}>סמן כמומלץ</button>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </div>
      )}

      {selected && <Report161d file={file} s={selected} eligibilityDate={d.eligibilityDate} basis={d.eligibilityBasis} />}
    </div>
  );
}

function Report161d({ file, s, eligibilityDate, basis }: { file: ClientFile; s: FixationScenario; eligibilityDate: string; basis: string | null }) {
  const r = s.result as FixationResult;
  const c = file.client;
  const qp = file.pensionPayers.filter((p) => p.isQualifyingPension);
  const total = qp.reduce((x, p) => x + p.monthlyGross, 0);
  const exempt = r.monthlyExempt ?? r.possibleMonthlyExempt;
  return (
    <div className="stack">
      <div className="row no-print"><h2>דוח להגשת 161ד — תרחיש "{s.label}"</h2><div className="spacer" /><button className="primary" onClick={() => window.print()}>הדפסה / PDF</button></div>
      <div className="card">
        <h3>א. פרטי המבקש</h3>
        <div className="kv">
          <span>שם</span><span className="v">{c.firstName} {c.lastName}</span>
          <span>ת״ז</span><span className="v">{c.idNumberLast4 ? `···${c.idNumberLast4}` : '—'}</span>
          <span>תאריך לידה</span><span className="v">{dmy(c.birthDate)}</span>
          <span>פקיד שומה</span><span className="v">{c.assessingOffice ?? '—'}</span>
        </div>
      </div>
      <div className="card">
        <h3>ב. יום הזכאות</h3>
        <p>{dmy(eligibilityDate)} — {basis === 'retirement_age' ? 'הגעה לגיל פרישה' : 'תחילת קבלת קצבה מזכה'}</p>
      </div>
      <div className="card table-wrap">
        <h3>ג. משלמי הקצבה המזכה</h3>
        <table><thead><tr><th>משלם</th><th>תיק ניכויים</th><th>תחילה</th><th className="num">ברוטו חודשי</th><th className="num">חלק מהפטור*</th></tr></thead>
          <tbody>{qp.map((p) => <tr key={p.id}><td>{p.name}</td><td>{p.deductionsFileNo ?? '—'}</td><td>{dmy(p.startDate)}</td><td className="num">{ils(p.monthlyGross)}</td><td className="num">{total ? ils(Math.round((exempt * p.monthlyGross) / total)) : '—'}</td></tr>)}</tbody>
        </table>
        <p className="small muted">* חלוקה יחסית לגובה הקצבה — הצעה בלבד; את החלוקה בפועל בוחרים בטופס.</p>
      </div>
      <div className="card table-wrap">
        <h3>ד. מענקים פטורים ב-32 השנים שלפני יום הזכאות</h3>
        {file.grants.filter((g) => g.treatment === 'exempt').length === 0 ? <p>אין</p> : (
          <table><thead><tr><th>מעסיק</th><th>תאריך</th><th className="num">סכום פטור</th><th>שנות עבודה</th></tr></thead>
            <tbody>{file.grants.filter((g) => g.treatment === 'exempt').map((g) => <tr key={g.id}><td>{file.employments.find((e) => e.id === g.employmentId)?.employerName}</td><td>{dmy(g.paidOn)}</td><td className="num">{ils(g.exemptAmount)}</td><td>{g.yearsOfService}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <div className="card table-wrap">
        <h3>ה. היוונים פטורים קודמים</h3>
        {file.commutations.filter((x) => x.wasExempt).length === 0 ? <p>אין</p> : (
          <table><tbody>{file.commutations.filter((x) => x.wasExempt).map((x) => <tr key={x.id}><td>{dmy(x.date)}</td><td className="num">{ils(x.amount)}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="card">
        <h3>ו. אופן ניצול יתרת הסל</h3>
        <div className="kv">
          <span>יתרת סל</span><span className="v">{ils(r.remainingBasket)}</span>
          <span>להיוון פטור</span><span className="v">{ils(r.commutationNow)}</span>
          <span>לפטור על הקצבה</span><span className="v">{ils(r.remainingForPension)}</span>
          <span>פטור חודשי בשנת הזכאות</span><span className="v">{ils(exempt)}</span>
          <span>שיעור יחסי מקובע</span><span className="v">{(r.pensionShareDisplay * 100).toFixed(4)}%</span>
        </div>
      </div>
      <Projection r={r} monthlyPension={total || undefined} />
      <Trace r={r} />
      <div className="card small">
        <h3>מסמכים לצרף</h3>
        <ul>
          <li>טופס 161 לכל מענק פרישה</li>
          <li>אישור משלם הקצבה על גובה הקצבה ותחילתה</li>
          <li>צילום ת״ז</li>
          {file.commutations.some((x) => x.wasExempt) && <li>אישורים על היוונים קודמים</li>}
        </ul>
        <p className="muted">נבנה {new Date(s.createdAt).toLocaleString('he-IL')} · פרמטרים {s.paramsVersion} · מנוע {s.engineVersion}. מחייב בדיקה וחתימה של בעל רישיון לפני הגשה.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function OutcomeCard({ o, compact }: { o: RunResult['outcomes'][number]; compact?: boolean }) {
  const st = RULE_STATUS[o.status];
  return (
    <div className="outcome">
      <div className="row">
        <span className={`badge ${st.tone}`}>{st.he}</span>
        <span className="title">{o.titleHe}{o.taxYear ? ` — ${o.taxYear}` : ''}</span>
        <div className="spacer" />
        {o.estimatedValue && <span className="badge b-good">{ils0(o.estimatedValue.min)}–{ils0(o.estimatedValue.max)}</span>}
        {o.deadline && <span className="badge b-bad">עד {dmy(o.deadline)}</span>}
      </div>
      <p className="small" style={{ margin: '0.4rem 0' }}>{o.explanationHe}</p>
      {!compact && (
        <div className="small stack">
          {o.downsideRiskHe && <div className="note warn">{o.downsideRiskHe}</div>}
          {o.missing.length > 0 && <div><strong>חסר:</strong> {o.missing.join(' · ')}</div>}
          {o.actions.length > 0 && <div><strong>פעולה:</strong> {o.actions.map((a, i) => <span key={i}>{i > 0 && ' · '}{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.labelHe}</a> : a.labelHe}{a.form && ` (טופס ${a.form})`}</span>)}</div>}
          {o.documents.length > 0 && <div><strong>מסמכים:</strong> {o.documents.join(' · ')}</div>}
          {o.estimatedValue && <div className="muted">בסיס האומדן: {o.estimatedValue.basisHe}</div>}
          {o.sources.length > 0 && <div className="muted">מקור: {o.sources.map((s, i) => <span key={i}>{i > 0 && ' · '}{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</span>)}</div>}
          {o.unverifiedParams.length > 0 && <div className="muted">פרמטרים לאימות: <bdi>{o.unverifiedParams.join(', ')}</bdi></div>}
        </div>
      )}
    </div>
  );
}

function Rights({ file, run }: { file: ClientFile; run?: RunResult }) {
  const db = useDB();
  const [showAll, setShowAll] = useState(false);
  if (!run) return null;
  const items = db.rights.filter((r) => r.clientId === file.client.id).sort((a, b) => b.priorityScore - a.priorityScore);

  const sync = () => {
    const runId = newId('run');
    const existing = getDB().rights.filter((r) => r.clientId === file.client.id);
    const plan = reconcile(file.client.id, OFFICE_ID, runId, run, existing);
    const updated = existing.map((it) => {
      const u = plan.update.find((x) => x.id === it.id);
      return u ? { ...it, ...u.patch, updatedAt: nowStamp() } : it;
    });
    const created: RightsItem[] = plan.create.map((c) => ({ ...c, id: newId('r'), createdAt: nowStamp(), updatedAt: nowStamp() }));
    setRights(file.client.id, [...updated, ...created], runId);
  };

  const shown = run.outcomes.filter((o) => showAll || o.status !== 'not_eligible');
  const domains = ['fixation_161d', 'tax_refund', 'national_insurance'] as const;

  return (
    <div className="stack">
      <div className="card">
        <div className="row">
          <h2>משימות</h2><div className="spacer" />
          <button className="primary" onClick={sync}>עדכון משימות מהבדיקה</button>
        </div>
        <p className="small muted">הבדיקה רצה מחדש בכל שינוי בתיק. "עדכון משימות" יוצר משימה לכל ממצא פתוח, ולא משנה סטטוס שקבעתם ידנית.</p>
        {items.length === 0 ? <p className="muted">עדיין אין משימות — לחצו "עדכון משימות מהבדיקה".</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>תחום</th><th>נושא</th><th>סטטוס</th><th>מועד</th><th className="num">אומדן</th><th>הערות</th></tr></thead>
            <tbody>{items.map((it) => {
              const o = run.outcomes.find((x) => x.key === it.outcomeKey);
              return (
                <tr key={it.id}>
                  <td className="small">{DOMAIN[it.domain]}</td>
                  <td>{o?.titleHe ?? it.ruleId}{it.taxYear ? ` — ${it.taxYear}` : ''}{it.engineChangedSinceReview && <div><span className="badge b-warn">הבדיקה השתנתה — לעבור שוב</span> <button className="link small" onClick={() => updateRightsItem(it.id, { engineChangedSinceReview: false })}>סומן כנבדק</button></div>}</td>
                  <td><select value={it.workStatus} onChange={(e) => updateRightsItem(it.id, { workStatus: e.target.value as WorkStatus })}>{Object.entries(WORK_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td>{it.deadline ? dmy(it.deadline) : '—'}</td>
                  <td className="num">{it.estimatedValue ? `${ils0(it.estimatedValue.min)}–${ils0(it.estimatedValue.max)}` : '—'}</td>
                  <td style={{ minWidth: 160 }}><input value={it.notes ?? ''} onChange={(e) => updateRightsItem(it.id, { notes: e.target.value })} /></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>

      <div className="row">
        <h2>ממצאי הבדיקה</h2><div className="spacer" />
        <label className="row small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> הצגת "לא זכאי"</label>
      </div>
      {run.ruleErrors.length > 0 && <div className="note bad">כללים שנכשלו: {run.ruleErrors.map((e) => `${e.ruleId}: ${e.message}`).join(' · ')}</div>}
      {domains.map((dm) => {
        const os = shown.filter((o) => o.domain === dm);
        if (!os.length) return null;
        return (
          <div key={dm} className="stack">
            <h3>{DOMAIN[dm]}</h3>
            {os.map((o) => <OutcomeCard key={o.key} o={o} />)}
          </div>
        );
      })}
      <p className="small muted">מנוע {run.engineVersion} · פרמטרים {run.paramsVersion} · נכון ל-{dmy(run.asOf)}</p>
    </div>
  );
}
