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

Deno.test("toDecimalString formats terminating and integer values", () => {
  assertEquals(rational(1, 2).toDecimalString(), "0.5");
  assertEquals(rational(5, 2).toDecimalString(), "2.5");
  assertEquals(rational(-1, 4).toDecimalString(), "-0.25");
  assertEquals(rational(2, 1).toDecimalString(), "2");
  assertEquals(rational(1, 3).toDecimalString(6), "0.333333");
});

Deno.test("isNegative / isZero", () => {
  assertEquals(rational(-1, 2).isNegative(), true);
  assertEquals(rational(0, 2).isZero(), true);
  assertEquals(rational(1, 2).isNegative(), false);
});
