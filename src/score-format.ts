import { Rational } from "./rational.ts";

/** Fraction string for display (integer or a/b). */
export function formatScore(score: Rational | null | undefined): string {
  if (!score) return "0";
  return score.toFractionString();
}

/** Decimal string for display/share context, rounded from the exact rational. */
export function formatScoreDecimal(
  score: Rational | null | undefined,
  digits = 2,
): string {
  if (!score) return (0).toFixed(Math.max(0, Math.trunc(digits)));
  return score.toDecimalFixed(digits);
}
