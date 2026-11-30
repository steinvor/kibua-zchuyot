import { useMemo, useRef, useState } from 'react';
import type { ClientFile, MaritalStatus, Sex } from '../core/model/types';
import { runRules } from '../core/engine/rules/run';
import { addClient, exportJSON, importJSON, newClientFile, row, useDB } from '../store';
import { Field } from '../ui/components';
import { dmy, ils0, newId, todayISO, validIsraeliId } from '../ui/format';
import { FIXATION_STATUS, MARITAL } from '../ui/labels';
import { go } from '../router';

function summarize(f: ClientFile) {
  try {
    const run = runRules(f, todayISO());
    const actionable = run.outcomes.filter((o) => o.status === 'eligible' || o.status === 'possibly_eligible');
    const value = actionable.reduce((s, o) => s + (o.estimatedValue ? o.estimatedValue.max : 0), 0);
    const deadlines = run.outcomes.filter((o) => o.deadline && o.status !== 'not_eligible' && o.status !== 'info').map((o) => o.deadline!).sort();
    return { status: run.derived.computedFixationStatus, top: run.outcomes[0], value, deadline: deadlines[0], age: run.derived.age.years, open: actionable.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export function ClientList() {
  const db = useDB();
  const [q, setQ] = useState('');
  const [showNew, setShowNew] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(
    () => db.clients
      .filter((f) => `${f.client.firstName} ${f.client.lastName} ${f.client.idNumberLast4}`.includes(q.trim()))
      .map((f) => ({ f, s: summarize(f) })),
    [db.clients, q],
  );

  const doExport = () => {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `גיבוי-תיקי-לקוחות-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const doImport = async (file: File) => {
    if (!confirm('ייבוא גיבוי יחליף את כל הנתונים הקיימים בדפדפן הזה. להמשיך?')) return;
    try { importJSON(await file.text()); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="container stack">
      <div className="row">
        <div>
          <h1>תיקי לקוחות</h1>
          <p className="muted">קיבוע זכויות, החזרי מס ל-6 שנים וביטוח לאומי — לכל לקוח.</p>
        </div>
        <div className="spacer" />
        <button className="primary" onClick={() => setShowNew(true)}>+ לקוח חדש</button>
      </div>

      <div className="note info small">
        הנתונים נשמרים רק בדפדפן במחשב הזה ואינם מוצפנים. זו גרסה לעבודה אישית — לפני עבודה עם מידע של לקוחות אמיתיים במשרד
        נדרשת גרסת שרת עם הצפנה, הרשאות ויומן גישה. מומלץ לגבות באופן קבוע.
      </div>

      <div className="row">
        <input style={{ maxWidth: 320 }} placeholder="חיפוש לפי שם או 4 ספרות ת״ז" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="spacer" />
        <button onClick={() => addClient(demoClient())}>טען לקוח לדוגמה</button>
        <button onClick={doExport} disabled={!db.clients.length}>גיבוי (ייצוא)</button>
        <button onClick={() => fileRef.current?.click()}>שחזור (ייבוא)</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
      </div>

      {rows.length === 0 ? (
        <div className="card muted">אין לקוחות עדיין. הוסיפו לקוח חדש או טענו לקוח לדוגמה.</div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>לקוח</th><th>גיל</th><th>161ד</th><th>הפעולה החשובה ביותר</th><th>מועד קרוב</th><th className="num">פוטנציאל</th></tr>
            </thead>
            <tbody>
              {rows.map(({ f, s }) => (
                <tr key={f.client.id} className="clickable" onClick={() => go(`/clients/${f.client.id}/overview`)}>
                  <td><strong>{f.client.firstName} {f.client.lastName}</strong>{f.client.idNumberLast4 && <div className="small muted">ת״ז ···{f.client.idNumberLast4}</div>}</td>
                  {'error' in s ? (
                    <td colSpan={5} className="small" style={{ color: 'var(--bad)' }}>{s.error}</td>
                  ) : (
                    <>
                      <td>{s.age}</td>
                      <td><span className={`badge ${FIXATION_STATUS[s.status].tone}`}>{FIXATION_STATUS[s.status].he}</span></td>
                      <td className="small">{s.top ? s.top.titleHe : '—'}{s.open > 1 && <span className="muted"> (+{s.open - 1})</span>}</td>
                      <td>{s.deadline ? dmy(s.deadline) : '—'}</td>
                      <td className="num">{s.value ? `עד ${ils0(s.value)}` : '—'}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showNew && <NewClientModal onClose={() => setShowNew(false)} />}
    </div>
  );
}

function NewClientModal({ onClose }: { onClose: () => void }) {
  const [firstName, setFirst] = useState('');
  const [lastName, setLast] = useState('');
  const [birthDate, setBirth] = useState('');
  const [sex, setSex] = useState<Sex>('male');
  const [marital, setMarital] = useState<MaritalStatus>('married');
  const [idNumber, setIdNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const idOk = !idNumber || validIsraeliId(idNumber);
  const ok = firstName && lastName && birthDate && consent && idOk;

  const save = () => {
    const f = newClientFile({
      firstName, lastName, birthDate, sex, maritalStatus: marital, phone: phone || undefined,
      idNumberLast4: idNumber ? idNumber.replace(/\D/g, '').slice(-4) : '',
    });
    addClient(f);
    onClose();
    go(`/clients/${f.client.id}/details`);
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="לקוח חדש">
        <h2>לקוח חדש</h2>
        <div className="grid3">
          <Field label="שם פרטי"><input value={firstName} onChange={(e) => setFirst(e.target.value)} autoFocus /></Field>
          <Field label="שם משפחה"><input value={lastName} onChange={(e) => setLast(e.target.value)} /></Field>
          <Field label="תאריך לידה"><input type="date" value={birthDate} onChange={(e) => setBirth(e.target.value)} /></Field>
          <Field label="מין"><select value={sex} onChange={(e) => setSex(e.target.value as Sex)}><option value="male">גבר</option><option value="female">אישה</option></select></Field>
          <Field label="מצב משפחתי">
            <select value={marital} onChange={(e) => setMarital(e.target.value as MaritalStatus)}>
              {Object.entries(MARITAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="טלפון"><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        <Field label="ת״ז (אופציונלי)" hint="נבדקת ספרת הביקורת; נשמרות רק 4 הספרות האחרונות">
          <input inputMode="numeric" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
        </Field>
        {!idOk && <div className="note bad small">מספר ת״ז לא תקין (ספרת ביקורת)</div>}
        <label className="row small"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> הלקוח נתן הסכמה לאיסוף ועיבוד המידע לצורך בדיקת זכויות</label>
        <div className="row">
          <button className="primary" disabled={!ok} onClick={save}>יצירת תיק</button>
          <button onClick={onClose}>ביטול</button>
        </div>
      </div>
    </div>
  );
}

/** Man born 05/1958, retired 04/2025 with 8,000 ₪ pension, a 300,000 exempt grant, no 161ד, NI not claimed. */
function demoClient(): ClientFile {
  const f = newClientFile({ firstName: 'ישראל', lastName: 'לדוגמה', birthDate: '1958-05-01', sex: 'male', maritalStatus: 'married', idNumberLast4: '0000' });
  const id = f.client.id;
  const empId = newId('e');
  const payerId = newId('p');
  f.client.lifecycle = 'active';
  f.family = [{ ...row(), id: newId('f'), clientId: id, relation: 'spouse', receivesOwnOldAgePension: true }];
  f.creditPointFacts = { clientId: id, academicDegree: null, dischargedSoldier: null, supportsDisabledRelative: false };
  f.employments = [{ ...row(), id: empId, clientId: id, employerName: 'חברה לדוגמה בע"מ', from: '1993-01-01', to: '2025-04-30', isSalariedInIsrael: true, endReason: 'retirement' }];
  f.grants = [{ ...row(), id: 'מענק-פרישה', clientId: id, employmentId: empId, paidOn: '2025-05-15', grossAmount: 45_000_000, exemptAmount: 30_000_000, taxableAmount: 15_000_000, treatment: 'exempt', yearsOfService: 32 }];
  f.pensionPayers = [{ ...row(), id: payerId, clientId: id, name: 'קרן פנסיה לדוגמה', type: 'pension_fund', isQualifyingPension: true, startDate: '2025-05-01', monthlyGross: 800_000 }];
  const y2025 = f.taxYears.find((t) => t.taxYear === 2025);
  if (y2025) {
    y2025.taxCoordinationDone = false;
    y2025.annualReturnFiled = false;
    y2025.dataCompleteness = 'complete';
    y2025.incomeLines = [
      { id: newId('l'), sourceType: 'salary', payerName: 'חברה לדוגמה בע"מ', months: 4, gross: 8_000_000, taxWithheld: 1_500_000, creditPointsApplied: 2.25 },
      { id: newId('l'), sourceType: 'pension', payerName: 'קרן פנסיה לדוגמה', pensionPayerId: payerId, months: 8, gross: 6_400_000, taxWithheld: 900_000, creditPointsApplied: 0, exemption9AApplied: 0 },
    ];
  }
  if (f.nationalInsurance) {
    f.nationalInsurance.insuredMonthsTotal = 420;
    f.nationalInsurance.insuredMonthsLast10Years = 120;
    f.nationalInsurance.currentMonthlyEarnedIncome = 0;
  }
  return f;
}
