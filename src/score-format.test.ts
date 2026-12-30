import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { formatScore, formatScoreDecimal } from "./score-format.ts";
import { rational } from "./rational.ts";

Deno.test("formatScore shows fraction for rationals", () => {
  assertEquals(formatScore(rational(5, 2)), "5/2");
  assertEquals(formatScore(rational(-4, 1)), "-4");
  assertEquals(formatScore(rational(1, 3)), "1/3");
  assertEquals(formatScore(null), "0");
});

Deno.test("formatScoreDecimal shows decimal", () => {
  assertEquals(formatScoreDecimal(rational(5, 2)), "2.50");
  assertEquals(formatScoreDecimal(rational(1, 3)), "0.33");
  assertEquals(formatScoreDecimal(rational(2, 3)), "0.67");
  assertEquals(formatScoreDecimal(rational(1, 200)), "0.01");
  assertEquals(formatScoreDecimal(rational(4, 1)), "4.00");
  assertEquals(formatScoreDecimal(null), "0.00");
});
