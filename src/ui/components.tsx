import { useEffect, useState, type ReactNode } from 'react';
import type { Agorot } from '../core/model/types';
import type { FixationResult } from '../core/engine/fixation';
import { monthlyExemptForYear } from '../core/engine/fixation';
import { TAX_YEARS } from '../core/params/il-pension';
import { ils, parseShekels, pct, shekelsText } from './format';

export function MoneyInput({ value, onChange, placeholder, id }: {
  value: Agorot | undefined; onChange: (v: Agorot | undefined) => void; placeholder?: string; id?: string;
}) {
  const [text, setText] = useState(shekelsText(value));
  useEffect(() => {
    if (parseShekels(text) !== value) setText(shekelsText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      id={id}
      className="money"
      inputMode="decimal"
      placeholder={placeholder ?? '0'}
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        const v = parseShekels(t);
        if (v !== undefined || t.trim() === '') onChange(v);
      }}
      onBlur={() => setText(shekelsText(parseShekels(text)))}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function TriState({ value, onChange, labels = ['כן', 'לא', 'לא ידוע'] }: {
  value: boolean | null | undefined; onChange: (v: boolean | null) => void; labels?: [string, string, string];
}) {
  return (
    <div className="seg" role="group">
      <button type="button" className={value === true ? 'on' : ''} onClick={() => onChange(true)}>{labels[0]}</button>
      <button type="button" className={value === false ? 'on' : ''} onClick={() => onChange(false)}>{labels[1]}</button>
      <button type="button" className={value === null || value === undefined ? 'on' : ''} onClick={() => onChange(null)}>{labels[2]}</button>
    </div>
  );
}

export function Notes({ warnings, unverified }: { warnings: string[]; unverified?: string[] }) {
  if (!warnings.length && !unverified?.length) return null;
  return (
    <div className="stack">
      {warnings.length > 0 && (
        <div className="note warn">
          <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
      {unverified && unverified.length > 0 && (
        <div className="note info small">
          פרמטרים שטרם אומתו מול רשות המסים: <bdi>{unverified.join(', ')}</bdi>
        </div>
      )}
    </div>
  );
}

export function FixationSummary({ r, monthlyPension }: { r: FixationResult; monthlyPension?: Agorot }) {
  const exempt = r.monthlyExempt ?? r.possibleMonthlyExempt;
  const share = monthlyPension ? Math.min(1, exempt / monthlyPension) : null;
  return (
    <div className="stack">
      <div className="hero card">
        <div className="muted">פטור ממס על הקצבה בכל חודש ({r.eligibilityYear})</div>
        <div className="big"><bdi>{ils(exempt)}</bdi></div>
        {share !== null && monthlyPension ? (
          <>
            <div className="bar" aria-hidden="true">
              <div className="ex" style={{ width: `${share * 100}%` }} />
              <div className="tx" style={{ width: `${(1 - share) * 100}%` }} />
            </div>
            <div className="small muted">
              {pct(share, 0)} מהקצבה פטורים · חייב במס: <bdi>{ils(r.monthlyTaxable)}</bdi>
            </div>
          </>
        ) : (
          <div className="small muted">פטור אפשרי — הזינו את גובה הקצבה כדי לראות את החלק הפטור בפועל</div>
        )}
      </div>
      <div className="card">
        <h3>הסל במספרים</h3>
        <div className="kv">
          <span>סל פטור מלא</span><span className="v">{ils(r.fullBasket)}</span>
          <span>הפחתת מענקים פטורים (× 1.35)</span><span className="v">−{ils(r.grantsDeduction)}</span>
          <span>הפחתת היוונים פטורים קודמים</span><span className="v">−{ils(r.commutationsDeduction)}</span>
          <span>יתרת סל</span><span className="v">{ils(r.remainingBasket)}</span>
          <span>הקצאה להיוון פטור עכשיו</span><span className="v">−{ils(r.commutationNow)}</span>
          <span><strong>נשאר לפטור על הקצבה</strong></span><span className="v"><strong>{ils(r.remainingForPension)}</strong></span>
          <span>שיעור יחסי מקובע</span><span className="v">{pct(r.pensionShareDisplay, 2)}</span>
        </div>
      </div>
    </div>
  );
}

export function Projection({ r, monthlyPension }: { r: FixationResult; monthlyPension?: Agorot }) {
  const years = Object.keys(TAX_YEARS).map(Number).filter((y) => y >= r.eligibilityYear).sort();
  const rows = years.flatMap((y) => {
    try {
      const x = monthlyExemptForYear(r.pensionShare, y, monthlyPension);
      return [{ y, ...x }];
    } catch {
      return [];
    }
  });
  if (rows.length < 2) return null;
  return (
    <div className="card">
      <h3>תחזית לשנים הבאות</h3>
      <p className="small muted">השיעור היחסי נשאר קבוע; הפטור בשקלים עולה עם שיעור הפטור של כל שנה.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>שנה</th><th className="num">פטור חודשי</th><th>סטטוס</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.y}>
                <td>{x.y}</td>
                <td className="num">{ils(x.exempt)}</td>
                <td>{x.unverifiedParams.length ? <span className="badge b-warn">לאמת</span> : <span className="badge b-good">מאומת</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Trace({ r }: { r: FixationResult }) {
  return (
    <details className="card">
      <summary>איך חישבנו — שלב אחר שלב</summary>
      <div className="table-wrap">
        <table>
          <thead><tr><th>שלב</th><th>נוסחה</th><th className="num">תוצאה</th></tr></thead>
          <tbody>
            {r.trace.map((t, i) => (
              <tr key={i}><td>{t.label}</td><td className="small"><bdi>{t.formula}</bdi></td><td className="num">{t.result}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">גרסת פרמטרים {r.paramsVersion} · מנוע {r.engineVersion}</p>
    </details>
  );
}

export function Disclaimer() {
  return (
    <p className="footer-note">
      החישוב הוא הערכה לצורך תכנון בלבד, לפי ס' 9א לפקודת מס הכנסה והפרמטרים המוצגים. הוא אינו מחליף החלטה של פקיד השומה
      או ייעוץ של בעל רישיון (יועץ פנסיוני, רו"ח, יועץ מס). יש לאמת פרמטרים המסומנים "לאמת" מול רשות המסים לפני הגשת טופס 161ד.
    </p>
  );
}
