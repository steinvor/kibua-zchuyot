import type { Agorot, ISODate } from '../core/model/types';

const ILS = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ILS0 = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 });

export const ils = (a: Agorot | null | undefined) => (a === null || a === undefined ? '—' : ILS.format(a / 100));
export const ils0 = (a: Agorot | null | undefined) => (a === null || a === undefined ? '—' : ILS0.format(a / 100));
export const num = (n: number) => NUM.format(n);
export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;

/** "400,000.5" → 40000050 agorot; empty/invalid → undefined */
export function parseShekels(s: string): Agorot | undefined {
  const clean = s.replace(/[,\s₪]/g, '');
  if (!clean) return undefined;
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return undefined;
  const [i, f = ''] = clean.split('.');
  return Number(i) * 100 + Number((f + '00').slice(0, 2));
}

export function shekelsText(a: Agorot | undefined): string {
  if (a === undefined) return '';
  const s = (a / 100).toFixed(2).replace(/\.00$/, '');
  const [i, f] = s.split('.');
  return Number(i).toLocaleString('en-US') + (f ? '.' + f : '');
}

export const dmy = (d: ISODate | null | undefined) => {
  if (!d) return '—';
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
};

export const todayISO = (): ISODate => {
  const t = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
};

export const nowStamp = () => new Date().toISOString();

let counter = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Israeli ID check digit (ת"ז) */
export function validIsraeliId(id: string): boolean {
  const s = id.replace(/\D/g, '');
  if (!s || s.length > 9) return false;
  const p = s.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let x = Number(p[i]) * ((i % 2) + 1);
    if (x > 9) x -= 9;
    sum += x;
  }
  return sum % 10 === 0;
}
