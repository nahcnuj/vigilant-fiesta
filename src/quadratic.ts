import { Rational } from "./rational.ts";

/**
 * Exact number in Q(sqrt(2)): a + b*sqrt(2), where a,b are rational.
 * Used for score keeping so diagonal (sqrt(2)) bonuses are exact during play.
 */
export class Quadratic {
  readonly a: Rational;
  readonly b: Rational;

  private constructor(a: Rational, b: Rational) {
    this.a = a;
    this.b = b;
  }

  static of(a: Rational, b: Rational = Rational.zero()): Quadratic {
    return new Quadratic(a, b);
  }

  static zero(): Quadratic {
    return new Quadratic(Rational.zero(), Rational.zero());
  }

  static fromRational(a: Rational): Quadratic {
    return new Quadratic(a, Rational.zero());
  }

  /** r * sqrt(2) */
  static sqrt2Times(r: Rational): Quadratic {
    return new Quadratic(Rational.zero(), r);
  }

  isFinite(): boolean {
    return this.a.isFinite() && this.b.isFinite();
  }

  isZero(): boolean {
    return this.a.isZero() && this.b.isZero();
  }

  add(other: Quadratic): Quadratic {
    return new Quadratic(this.a.add(other.a), this.b.add(other.b));
  }

  sub(other: Quadratic): Quadratic {
    return new Quadratic(this.a.sub(other.a), this.b.sub(other.b));
  }

  neg(): Quadratic {
    return new Quadratic(Rational.zero().sub(this.a), Rational.zero().sub(this.b));
  }

  /** Exact sign test. */
  isNegative(): boolean {
    const a = this.a;
    const b = this.b;
    if (b.isZero()) return a.isNegative();
    if (a.isZero()) return b.isNegative();
    const aNeg = a.isNegative();
    const bNeg = b.isNegative();
    if (aNeg && bNeg) return true;
    if (!aNeg && !bNeg) return false;
    // compare |a|^2 vs 2*|b|^2
    // a + b*sqrt2 < 0 ?
    const a2 = a.mul(a); // positive
    const b2Times2 = b.mul(b).add(b.mul(b)); // 2*b^2
    // if a > 0, b < 0: negative when a^2 < 2*b^2
    if (!aNeg && bNeg) return cmpRational(a2, b2Times2) < 0;
    // if a < 0, b > 0: negative when 2*b^2 < a^2
    return cmpRational(b2Times2, a2) < 0;
  }

  toNumber(): number {
    return this.a.toNumber() + this.b.toNumber() * Math.SQRT2;
  }

  /** Decimal approximation for final display. */
  toDecimalFixed(digits = 2): string {
    const n = this.toNumber();
    if (!Number.isFinite(n)) return String(n);
    return n.toFixed(Math.max(0, Math.trunc(digits)));
  }

  /**
   * Exact display string.
   * Examples: "0", "3", "1/3", "√2", "-√2", "2√2", "1/2√2", "3+√2", "1-2√2"
   */
  toFractionString(): string {
    if (!this.isFinite()) return this.toNumber().toString();
    const aZero = this.a.isZero();
    const bZero = this.b.isZero();
    if (aZero && bZero) return "0";
    if (bZero) return this.a.toFractionString();
    const bStr = formatSqrt2Term(this.b);
    if (aZero) return bStr;
    // a + b*sqrt2
    const aStr = this.a.toFractionString();
    if (this.b.isNegative()) {
      // bStr already includes '-'
      return `${aStr}${bStr}`;
    }
    return `${aStr}+${bStr}`;
  }

  toString(): string {
    return this.toFractionString();
  }
}

function cmpRational(x: Rational, y: Rational): number {
  // both finite
  const d = x.sub(y);
  if (d.isZero()) return 0;
  return d.isNegative() ? -1 : 1;
}

function formatSqrt2Term(b: Rational): string {
  // assumes b != 0
  const neg = b.isNegative();
  const abs = neg ? Rational.zero().sub(b) : b;
  const sign = neg ? "-" : "";
  if (abs.isInteger() && abs.toNumber() === 1) return `${sign}√2`;
  // show coefficient*√2; for fraction coefficients use (p/q)√2? or p/q√2
  // Better: `2√2`, `1/3√2` is a bit ambiguous; use `2√2` and `(1/3)√2` for fractions.
  if (abs.isInteger()) return `${sign}${abs.toFractionString()}√2`;
  return `${sign}(${abs.toFractionString()})√2`;
}

export function quadratic(a: Rational, b: Rational = Rational.zero()): Quadratic {
  return Quadratic.of(a, b);
}
