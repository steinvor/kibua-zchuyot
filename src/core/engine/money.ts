// Exact arithmetic for money. Storage is integer agorot; intermediate values are
// exact rationals (bigint), rounded once at the end. This avoids the floating-point
// drift that makes a shekel amount differ from the Tax Authority's by an agora.

export type Agorot = number;

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};

export class Frac {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint, d: bigint = 1n) {
    if (d === 0n) throw new Error('Frac: division by zero');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d) || 1n;
    this.n = n / g;
    this.d = d / g;
  }

  static int(x: number | bigint): Frac {
    if (typeof x === 'number' && !Number.isInteger(x)) throw new Error(`Frac.int: not an integer: ${x}`);
    return new Frac(BigInt(x));
  }

  /** Exact conversion of a decimal literal (e.g. CPI 104.3, years 12.5). */
  static dec(x: number | string): Frac {
    const s = typeof x === 'number' ? x.toString() : x;
    if (/e/i.test(s)) throw new Error(`Frac.dec: exponent form not supported: ${s}`);
    const [i, f = ''] = s.split('.');
    return new Frac(BigInt(i + f), 10n ** BigInt(f.length));
  }

  static ratio(n: number, d: number): Frac { return new Frac(BigInt(n), BigInt(d)); }

  static readonly ZERO = new Frac(0n);
  static readonly ONE = new Frac(1n);

  add(o: Frac) { return new Frac(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o: Frac) { return new Frac(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o: Frac) { return new Frac(this.n * o.n, this.d * o.d); }
  div(o: Frac) { return new Frac(this.n * o.d, this.d * o.n); }
  cmp(o: Frac) { const x = this.n * o.d - o.n * this.d; return x < 0n ? -1 : x > 0n ? 1 : 0; }
  min(o: Frac) { return this.cmp(o) <= 0 ? this : o; }
  max(o: Frac) { return this.cmp(o) >= 0 ? this : o; }
  isZero() { return this.n === 0n; }

  /** Round half away from zero to an integer (used for agorot). */
  round(): number {
    const sign = this.n < 0n ? -1n : 1n;
    const an = this.n * sign;
    const q = (2n * an + this.d) / (2n * this.d);
    return Number(q * sign);
  }

  /** For display / ratios only — never feed back into money math. */
  toNumber(): number { return Number(this.n) / Number(this.d); }

  toJSON() { return { n: this.n.toString(), d: this.d.toString() }; }
  static fromJSON(j: { n: string; d: string }) { return new Frac(BigInt(j.n), BigInt(j.d)); }
}

/** basis points → Frac (5750 → 0.575) */
export const bp = (basisPoints: number) => Frac.ratio(basisPoints, 10_000);

export const shekels = (s: number): Agorot => Frac.dec(s).mul(Frac.int(100)).round();

const ILS = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2 });
export const formatILS = (a: Agorot) => ILS.format(a / 100);
