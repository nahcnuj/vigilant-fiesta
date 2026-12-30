import { assertEquals, assertThrows } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Rational, rational } from "./rational.ts";

Deno.test("rational normalizes sign and reduces", () => {
  assertEquals(rational(2, 4).toFractionString(), "1/2");
  assertEquals(rational(-2, 4).toFractionString(), "-1/2");
  assertEquals(rational(2, -4).toFractionString(), "-1/2");
  assertEquals(rational(-2, -4).toFractionString(), "1/2");
  assertEquals(rational(0, 5).toFractionString(), "0");
  assertEquals(rational(6, 3).toFractionString(), "2");
});

Deno.test("rational arithmetic", () => {
  assertEquals(rational(1, 2).add(rational(1, 3)).toFractionString(), "5/6");
  assertEquals(rational(1, 2).sub(rational(1, 3)).toFractionString(), "1/6");
  assertEquals(rational(2, 3).mul(rational(3, 4)).toFractionString(), "1/2");
  assertEquals(rational(2, 3).div(rational(4, 5)).toFractionString(), "5/6");
  assertEquals(rational(3, 1).sub(rational(7, 1)).toFractionString(), "-4");
});

Deno.test("division by zero throws", () => {
  assertThrows(() => rational(1, 2).div(rational(0, 1)));
  assertThrows(() => Rational.of(1, 0));
});

Deno.test("isNegative / isZero", () => {
  assertEquals(rational(-1, 2).isNegative(), true);
  assertEquals(rational(0, 2).isZero(), true);
  assertEquals(rational(1, 2).isNegative(), false);
});

Deno.test("arithmetic stays exact beyond Number.MAX_SAFE_INTEGER", () => {
  const p = 9_007_199_254_740_993n; // 2^53 + 1
  const sum = rational(1n, p).add(rational(1n, p + 2n));
  const expectedN = 2n * (p + 1n);
  const expectedD = p * (p + 2n);
  assertEquals(sum.n, expectedN);
  assertEquals(sum.d, expectedD);
  assertEquals(sum.toFractionString(), `${expectedN}/${expectedD}`);
  assertEquals(sum.sub(rational(1n, p)).toFractionString(), `1/${p + 2n}`);
});

Deno.test("toDecimalFixed rounds exact rationals without floating point", () => {
  assertEquals(rational(0).toDecimalFixed(2), "0.00");
  assertEquals(rational(1, 3).toDecimalFixed(2), "0.33");
  assertEquals(rational(2, 3).toDecimalFixed(2), "0.67");
  assertEquals(rational(1, 200).toDecimalFixed(2), "0.01");
  assertEquals(rational(-1, 3).toDecimalFixed(2), "-0.33");
  assertEquals(rational(999, 1000).toDecimalFixed(2), "1.00");
  assertEquals(rational(1, 8).toDecimalFixed(4), "0.1250");
  assertEquals(rational(5, 2).toDecimalFixed(2), "2.50");
});

Deno.test("toDecimalFixed defaults to 2 digits and handles digits=0 and integers", () => {
  assertEquals(rational(5, 2).toDecimalFixed(), "2.50");
  assertEquals(rational(4, 1).toDecimalFixed(), "4.00");
  assertEquals(rational(0).toDecimalFixed(), "0.00");
  assertEquals(rational(5, 2).toDecimalFixed(0), "3");
  assertEquals(rational(4, 1).toDecimalFixed(0), "4");
  assertEquals(rational(-5, 2).toDecimalFixed(0), "-3");
  assertEquals(rational(1, 3).toDecimalFixed(0), "0");
});

Deno.test("toFractionString and toString give exact fraction or integer for score display", () => {
  const score = rational(0).add(rational(1, 3)).add(rational(1, 2));
  assertEquals(score.toFractionString(), "5/6");
  assertEquals(score.toString(), "5/6");
  assertEquals(score.toDecimalFixed(), "0.83");
  assertEquals(Rational.zero().toFractionString(), "0");
  assertEquals(Rational.zero().toDecimalFixed(), "0.00");
});

Deno.test("nonFinite represents division by zero and fails isFinite", () => {
  const nf = Rational.nonFinite();
  assertEquals(rational(1, 3).isFinite(), true);
  assertEquals(nf.isFinite(), false);
  assertEquals(nf.toNumber(), Infinity);
  assertEquals(nf.toFractionString(), "Infinity");
  assertEquals(nf.toDecimalFixed(2), "Infinity");
  assertEquals(nf.isZero(), false);
  assertEquals(nf.isNegative(), false);
  assertEquals(rational(1).add(nf).isFinite(), false);
  assertEquals(rational(1).sub(nf).isFinite(), false);
  assertEquals(rational(1).mul(nf).isFinite(), false);
  assertEquals(rational(1).div(nf).isFinite(), false);
  assertEquals(nf.add(rational(1)).isFinite(), false);
});
