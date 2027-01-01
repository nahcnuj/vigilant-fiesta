import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Quadratic } from "./quadratic.ts";
import { Rational, rational } from "./rational.ts";

Deno.test("Quadratic zero and rational", () => {
  const q = Quadratic.zero();
  assertEquals(q.a, rational(0));
  assertEquals(q.b, rational(0));
  assertEquals(q.toNumber(), 0);
  assertEquals(q.toFractionString(), "0");
});

Deno.test("Quadratic add/sub", () => {
  const a = Quadratic.of(rational(1), rational(2)); // 1+2√2
  const b = Quadratic.of(rational(3), rational(-1)); // 3-√2
  const s = a.add(b);
  assertEquals(s.a, rational(4));
  assertEquals(s.b, rational(1));
  assertEquals(s.toFractionString(), "4+√2");
});

Deno.test("Quadratic sqrt2 term formatting", () => {
  assertEquals(Quadratic.sqrt2Times(rational(1)).toFractionString(), "√2");
  assertEquals(Quadratic.sqrt2Times(rational(2)).toFractionString(), "2√2");
  assertEquals(Quadratic.sqrt2Times(rational(1, 3)).toFractionString(), "(1/3)√2");
  assertEquals(Quadratic.of(rational(1), rational(-2)).toFractionString(), "1-2√2");
});

Deno.test("Quadratic isNegative", () => {
  assertEquals(Quadratic.of(rational(-1), rational(0)).isNegative(), true);
  assertEquals(Quadratic.of(rational(1), rational(0)).isNegative(), false);
  assertEquals(Quadratic.of(rational(0), rational(-1)).isNegative(), true);
  assertEquals(Quadratic.of(rational(-1), rational(1)).isNegative(), false); // -1+sqrt2 > 0
  assertEquals(Quadratic.of(rational(-2), rational(1)).isNegative(), true); // -2+1.414 <0
  assertEquals(Quadratic.of(rational(2), rational(-1)).isNegative(), false); // 2-sqrt2 >0
});

Deno.test("Quadratic toDecimalFixed approximates", () => {
  const q = Quadratic.of(rational(1), rational(1)); // 1+sqrt2
  assertEquals(q.toDecimalFixed(2), "2.41");
});
