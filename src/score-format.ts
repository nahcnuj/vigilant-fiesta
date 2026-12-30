import { Rational } from "./rational.ts";

/** Fraction string for display (integer or a/b). */
export function formatScore(score: Rational | null | undefined): string {
  if (!score) return "0";
  return score.toFractionString();
}

/** Decimal string for display/share context. */
export function formatScoreDecimal(score: Rational | null | undefined, digits = 2): string {
  if (!score) return (0).toFixed(digits);
  return formatDecimalNumber(score.toNumber(), digits);
}

/** Format a numeric score as decimal for share text (keep existing style: 2 decimals). */
export function formatDecimalNumber(value: number, digits = 2): string {
  // Avoid floating noise like 0.30000000000000004 by using toFixed for share/display.
  return value.toFixed(digits);
}
