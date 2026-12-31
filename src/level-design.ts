import type { Operator } from "./piece.ts";
import { DESIGNS as DESIGNS_2020_01_05 } from "./levels/2020-01-05.ts";

type LevelDistribution =
  /** Each block is drawn uniformly from all digits and operators. */
  | "uniform"
  /** Levels 0-5: numbers appear twice as often as operators (2:1). */
  | "mixed"
  /** Levels 6+: pairs are number-only or operator-only. */
  | "biased";

interface ForcedGameOver {
  negativeScore: boolean;
  divisionByZero: boolean;
}

export interface LevelDesign {
  readonly level: number;
  readonly scoreThreshold: number;
  readonly digits: readonly number[];
  readonly operators: readonly Operator[];
  readonly distribution: LevelDistribution;
  readonly forcedGameOver: ForcedGameOver;
}

/**
 * Rule revisions are scheduled by week (JST, Sunday-start) so a new rule set
 * can be deployed ahead of time and will take effect from the next week
 * regardless of release timing. Add new entries with an `effectiveFrom` of the
 * target week's Sunday (YYYY-MM-DD in JST) and a designs file under src/levels/.
 */
export interface RuleScheduleEntry {
  /** Effective-from date (JST calendar date, YYYY-MM-DD), inclusive. */
  readonly effectiveFrom: string;
  readonly designs: readonly LevelDesign[];
}

export const RULE_SCHEDULE: readonly RuleScheduleEntry[] = [
  { effectiveFrom: "2020-01-05", designs: DESIGNS_2020_01_05 },
];

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function jstDateString(now: Date): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isSunday(dateStr: string): boolean {
  // dateStr is YYYY-MM-DD interpreted as JST calendar date; check weekday.
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCDay() === 0;
}

function designsForDate(now: Date): readonly LevelDesign[] {
  const schedule = RULE_SCHEDULE;
  // Validate schedule entries: effectiveFrom must be a Sunday (JST week start).
  for (const entry of schedule) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.effectiveFrom) ||
      !isSunday(entry.effectiveFrom)
    ) {
      throw new Error(
        `RuleScheduleEntry.effectiveFrom must be a Sunday YYYY-MM-DD: ${entry.effectiveFrom}`,
      );
    }
  }
  const today = jstDateString(now);
  let active: readonly LevelDesign[] = DESIGNS_2020_01_05;
  let activeFrom = "";
  for (const entry of schedule) {
    if (entry.effectiveFrom <= today && entry.effectiveFrom >= activeFrom) {
      active = entry.designs;
      activeFrom = entry.effectiveFrom;
    }
  }
  return active;
}

function maxDefinedLevel(designs: readonly LevelDesign[]): LevelDesign {
  return designs[designs.length - 1] ??
    DESIGNS_2020_01_05[DESIGNS_2020_01_05.length - 1];
}

export function designForScore(score: number, now: Date): LevelDesign {
  const designs = designsForDate(now);
  if (score <= 0) return designs[0] ?? DESIGNS_2020_01_05[0];
  const design = designs.reduce(
    (current, next) => (score >= next.scoreThreshold ? next : current),
    designs[0],
  );
  if (score < 10_000) return design;
  const level = 2 + String(Math.max(0, Math.floor(score))).length;
  // Level 7+ extends beyond the table; keep using the active schedule's top design.
  const top = maxDefinedLevel(designs);
  const scoreThreshold = Math.pow(10, level - 3);
  return {
    level,
    scoreThreshold,
    digits: [...top.digits],
    operators: [...top.operators],
    distribution: top.distribution,
    forcedGameOver: { ...top.forcedGameOver },
  };
}

/**
 * Canonical score->level mapping used for play-record validation. Uses the
 * baseline schedule so validation remains stable across weekly rule revisions.
 */
export function levelForScore(score: number): number {
  return designForScore(score, new Date("2020-01-05T00:00:00+09:00")).level;
}
