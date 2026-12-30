/**
 * Immutable exact rational number (bigint numerator / denominator).
 * Finite values have denominator > 0; d === 0n represents a non-finite
 * result (division by zero), analogous to Infinity in floating point.
 */
export class Rational {
  readonly n: bigint;
  readonly d: bigint;

  private constructor(n: bigint, d: bigint) {
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    if (d === 0n) {
      this.n = n;
      this.d = 0n;
      return;
    }
    if (n === 0n) {
      this.n = 0n;
      this.d = 1n;
      return;
    }
    const g = gcd(abs(n), d);
    this.n = n / g;
    this.d = d / g;
  }

  static of(n: number | bigint, d: number | bigint = 1): Rational {
    const dd = toBigInt(d);
    if (dd === 0n) throw new RangeError("denominator must not be 0");
    return new Rational(toBigInt(n), dd);
  }

  static zero(): Rational {
    return new Rational(0n, 1n);
  }

  /** Non-finite result of division by zero; fails isFinite(). */
  static nonFinite(): Rational {
    return new Rational(1n, 0n);
  }

  isFinite(): boolean {
    return this.d !== 0n;
  }

  add(other: Rational): Rational {
    if (!this.isFinite() || !other.isFinite()) return Rational.nonFinite();
    return new Rational(
      this.n * other.d + other.n * this.d,
      this.d * other.d,
    );
  }

  sub(other: Rational): Rational {
    if (!this.isFinite() || !other.isFinite()) return Rational.nonFinite();
    return new Rational(
      this.n * other.d - other.n * this.d,
      this.d * other.d,
    );
  }

  mul(other: Rational): Rational {
    if (!this.isFinite() || !other.isFinite()) return Rational.nonFinite();
    return new Rational(this.n * other.n, this.d * other.d);
  }

  div(other: Rational): Rational {
    if (!this.isFinite() || !other.isFinite()) return Rational.nonFinite();
    if (other.n === 0n) throw new RangeError("division by zero");
    return new Rational(this.n * other.d, this.d * other.n);
  }

  isZero(): boolean {
    return this.isFinite() && this.n === 0n;
  }

  isNegative(): boolean {
    return this.isFinite() && this.n < 0n;
  }

  /** Numeric approximation for thresholds, analytics and legacy consumers. */
  toNumber(): number {
    if (!this.isFinite()) return this.n < 0n ? -Infinity : Infinity;
    return Number(this.n) / Number(this.d);
  }

  /** "a/b" for fractions, "a" for integers. */
  toFractionString(): string {
    if (!this.isFinite()) return this.n < 0n ? "-Infinity" : "Infinity";
    if (this.d === 1n) return String(this.n);
    return `${this.n}/${this.d}`;
  }

  /**
   * Decimal string rounded to exactly `digits` places (half-up, exact arithmetic).
   */
  toDecimalFixed(digits = 2): string {
    if (!this.isFinite()) return this.toFractionString();
    const places = Math.max(0, Math.trunc(digits));
    const sign = this.n < 0n ? "-" : "";
    const absN = abs(this.n);
    let intPart = absN / this.d;
    const rem = absN % this.d;
    const scale = 10n ** BigInt(places);
    let frac = (rem * scale) / this.d;
    const leftover = (rem * scale) % this.d;
    if (2n * leftover >= this.d) {
      frac += 1n;
      if (frac === scale) {
        frac = 0n;
        intPart += 1n;
      }
    }
    if (places === 0) return `${sign}${intPart}`;
    return `${sign}${intPart}.${frac.toString().padStart(places, "0")}`;
  }

  /**
   * Decimal string. Terminates naturally when possible; otherwise shows up to
   * maxDigits digits after the decimal point (trailing zeros trimmed).
   */
  toDecimalString(maxDigits = 10): string {
    if (!this.isFinite()) return this.toFractionString();
    if (this.d === 1n) return String(this.n);
    const sign = this.n < 0n ? "-" : "";
    const absN = abs(this.n);
    const intPart = absN / this.d;
    let rem = absN % this.d;
    if (rem === 0n) return `${sign}${intPart}`;
    let digits = "";
    for (let i = 0; i < maxDigits && rem !== 0n; i++) {
      rem *= 10n;
      digits += String(rem / this.d);
      rem = rem % this.d;
    }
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

function toBigInt(v: number | bigint): bigint {
  if (typeof v === "bigint") return v;
  if (!Number.isSafeInteger(v)) {
    throw new RangeError(`Rational.of expects safe integers, got ${v}`);
  }
  return BigInt(v);
}

function abs(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function rational(n: number | bigint, d: number | bigint = 1): Rational {
  return Rational.of(n, d);
}
