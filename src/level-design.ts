import type { Operator } from "./piece.ts";

export type LevelDistribution =
  /** Each block is drawn uniformly from all digits and operators. */
  | "uniform"
  /** Levels 0-5: numbers appear twice as often as operators (2:1). */
  | "mixed"
  /** Levels 6+: pairs are number-only or operator-only. */
  | "biased";

export interface ForcedGameOver {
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

function createLevelDesign(
  level: number,
  scoreThreshold: number,
  digits: number[],
  operators: Operator[],
  distribution: LevelDistribution,
  forcedGameOver: ForcedGameOver,
): LevelDesign {
  return {
    level,
    scoreThreshold,
    digits: [...digits],
    operators: [...operators],
    distribution,
    forcedGameOver,
  };
}

const INITIAL_DESIGNS: readonly LevelDesign[] = [
  createLevelDesign(
    0,
    0,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+"],
    "mixed",
    { negativeScore: false, divisionByZero: false },
  ),
  createLevelDesign(
    1,
    0,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+"],
    "mixed",
    { negativeScore: false, divisionByZero: false },
  ),
  createLevelDesign(
    2,
    10,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    3,
    50,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    4,
    250,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    5,
    1000,
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "mixed",
    { negativeScore: true, divisionByZero: true },
  ),
  createLevelDesign(
    6,
    5000,
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "biased",
    { negativeScore: true, divisionByZero: true },
  ),
];

/**
 * Rule revisions are scheduled by week (JST, Sunday-start) so a new rule set
 * can be deployed ahead of time and will take effect from the next week
 * regardless of release timing. Add new entries with an `effectiveFrom` of the
 * target week's Sunday (YYYY-MM-DD in JST).
 */
export interface RuleScheduleEntry {
  /** Effective-from date (JST calendar date, YYYY-MM-DD), inclusive. */
  readonly effectiveFrom: string;
  readonly designs: readonly LevelDesign[];
}

export const RULE_SCHEDULE: readonly RuleScheduleEntry[] = [
  { effectiveFrom: "2020-01-01", designs: INITIAL_DESIGNS },
];

/** Backward-compatible export: the initial (baseline) rule designs. */
export const LEVEL_DESIGNS: readonly LevelDesign[] = INITIAL_DESIGNS;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function jstDateString(now: Date): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Select the rule designs effective at `now` (JST calendar date). The latest
 * schedule entry whose `effectiveFrom` is on or before the current JST date
 * wins. Falls back to the initial designs when no entry matches.
 */
export function designsForDate(
  now: Date = new Date(),
  schedule: readonly RuleScheduleEntry[] = RULE_SCHEDULE,
): readonly LevelDesign[] {
  const today = jstDateString(now);
  let active: readonly LevelDesign[] = INITIAL_DESIGNS;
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
    INITIAL_DESIGNS[INITIAL_DESIGNS.length - 1];
}

export function designForLevel(
  level: number,
  now: Date = new Date(),
  schedule: readonly RuleScheduleEntry[] = RULE_SCHEDULE,
): LevelDesign {
  const designs = designsForDate(now, schedule);
  if (level < 0) return designs[0] ?? INITIAL_DESIGNS[0];
  const base = designs[Math.min(level, designs.length - 1)] ?? designs[0];
  if (level <= designs.length - 1) return base;
  const scoreThreshold = Math.pow(10, level - 3);
  const top = maxDefinedLevel(designs);
  return {
    level,
    scoreThreshold,
    digits: [...top.digits],
    operators: [...top.operators],
    distribution: top.distribution,
    forcedGameOver: { ...top.forcedGameOver },
  };
}

export function designForScore(
  score: number,
  now: Date = new Date(),
  schedule: readonly RuleScheduleEntry[] = RULE_SCHEDULE,
): LevelDesign {
  const designs = designsForDate(now, schedule);
  if (score <= 0) return designs[0] ?? INITIAL_DESIGNS[0];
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
  return designForScore(score, new Date("2020-01-01T00:00:00+09:00")).level;
}
