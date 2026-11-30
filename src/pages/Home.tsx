import { PARAMS_VERSION, TAX_YEARS } from '../core/params/il-pension';
import { ils } from '../ui/format';

export function Home() {
  const p = TAX_YEARS[2026];
  const ceiling = p?.qualifyingPensionCeiling.value ?? null;
  const rate = p?.exemptionRateBp.value ?? null;
  return (
    <div className="container stack">
      <div>
        <h1>קיבוע זכויות ומיצוי זכויות לפורשים</h1>
        <p className="muted">חישוב הפטור על הפנסיה לפי טופס 161ד, ובדיקת החזרי מס וזכויות בביטוח לאומי.</p>
      </div>
      <div className="grid2">
        <a className="card" href="#/calc" style={{ textDecoration: 'none', color: 'inherit' }}>
          <h2>מחשבון מהיר</h2>
          <p className="muted">לפורש/ת: כמה מהפנסיה תהיה פטורה ממס, וכמה אפשר להוון בפטור.</p>
          <span className="btn primary">למחשבון</span>
        </a>
        <a className="card" href="#/clients" style={{ textDecoration: 'none', color: 'inherit' }}>
          <h2>תיקי לקוחות</h2>
          <p className="muted">ליועצים: ניהול לקוחות, תרחישי 161ד, החזרי מס ל-6 שנים וקצבת זקנה.</p>
          <span className="btn primary">לתיקים</span>
        </a>
      </div>
      <div className="card small">
        <h3>נתוני 2026 בשימוש</h3>
        <div className="kv">
          <span>תקרת קצבה מזכה</span><span className="v">{ceiling !== null ? ils(ceiling) : '—'}</span>
          <span>שיעור פטור</span><span className="v">{rate !== null ? `${rate / 100}%` : '—'}</span>
          <span>סל פטור מלא</span><span className="v">{ceiling !== null && rate !== null ? ils(Math.round((ceiling * rate * 180) / 10_000)) : '—'}</span>
          <span>גרסת פרמטרים</span><span className="v">{PARAMS_VERSION}</span>
        </div>
      </div>
    </div>
  );
}
