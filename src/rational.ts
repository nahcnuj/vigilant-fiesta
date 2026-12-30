/** Immutable rational number (exact fraction). Denominator is always > 0. */
export class Rational {
  readonly n: number;
  readonly d: number;

  private constructor(n: number, d: number) {
    if (d === 0) throw new RangeError("denominator must not be 0");
    // normalize sign to denominator
    let nn = n;
    let dd = d;
    if (dd < 0) {
      nn = -nn;
      dd = -dd;
    }
    if (nn === 0) {
      this.n = 0;
      this.d = 1;
      return;
    }
    const g = gcd(Math.abs(nn), dd);
    this.n = nn / g;
    this.d = dd / g;
  }

  static of(n: number, d = 1): Rational {
    if (!Number.isFinite(n) || !Number.isFinite(d) || !Number.isInteger(n) || !Number.isInteger(d)) {
      throw new RangeError(`Rational.of expects integers, got ${n}/${d}`);
    }
    return new Rational(n, d);
  }

  static zero(): Rational {
    return new Rational(0, 1);
  }

  static fromInt(n: number): Rational {
    return Rational.of(n, 1);
  }

  add(other: Rational): Rational {
    return new Rational(this.n * other.d + other.n * this.d, this.d * other.d);
  }

  sub(other: Rational): Rational {
    return new Rational(this.n * other.d - other.n * this.d, this.d * other.d);
  }

  mul(other: Rational): Rational {
    return new Rational(this.n * other.n, this.d * other.d);
  }

  div(other: Rational): Rational {
    if (other.n === 0) throw new RangeError("division by zero");
    return new Rational(this.n * other.d, this.d * other.n);
  }

  neg(): Rational {
    return new Rational(-this.n, this.d);
  }

  isZero(): boolean {
    return this.n === 0;
  }

  isNegative(): boolean {
    return this.n < 0;
  }

  toNumber(): number {
    return this.n / this.d;
  }

  /** Integer value when denominator is 1; otherwise null. */
  toIntegerOrNull(): number | null {
    return this.d === 1 ? this.n : null;
  }

  /** "a/b" for fractions, "a" for integers. */
  toFractionString(): string {
    if (this.d === 1) return String(this.n);
    return `${this.n}/${this.d}`;
  }

  /**
   * Decimal string. Terminates naturally when possible; otherwise shows up to
   * maxDigits digits after the decimal point (trailing zeros trimmed).
   */
  toDecimalString(maxDigits = 10): string {
    if (this.d === 1) return String(this.n);
    const sign = this.n < 0 ? "-" : "";
    const absN = Math.abs(this.n);
    const intPart = Math.floor(absN / this.d);
    let rem = absN % this.d;
    if (rem === 0) return `${sign}${intPart}`;
    let digits = "";
    for (let i = 0; i < maxDigits && rem !== 0; i++) {
      rem *= 10;
      digits += String(Math.floor(rem / this.d));
      rem = rem % this.d;
    }
    // trim trailing zeros (but keep meaningful digits)
    digits = digits.replace(/0+$/, "");
    if (digits === "") return `${sign}${intPart}`;
    return `${sign}${intPart}.${digits}`;
  }

  equals(other: Rational): boolean {
    return this.n === other.n && this.d === other.d;
  }

  toString(): string {
    return this.toFractionString();
  }
}

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0 ? 1 : x;
}

export function rational(n: number, d = 1): Rational {
  return Rational.of(n, d);
}
