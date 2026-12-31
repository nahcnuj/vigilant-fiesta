import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import {
  designForLevel,
  designForScore,
  designsForDate,
  LEVEL_DESIGNS,
  levelForScore,
  RULE_SCHEDULE,
} from "./level-design.ts";
import { op } from "./piece.ts";

Deno.test("designForScore はスコア帯ごとにレベルデザインを返す", () => {
  assertEquals(designForScore(0), LEVEL_DESIGNS[0]);
  assertEquals(designForScore(1), LEVEL_DESIGNS[1]);
  assertEquals(designForScore(9), LEVEL_DESIGNS[1]);
  assertEquals(designForScore(10), LEVEL_DESIGNS[2]);
  assertEquals(designForScore(49), LEVEL_DESIGNS[2]);
  assertEquals(designForScore(50), LEVEL_DESIGNS[3]);
  assertEquals(designForScore(249), LEVEL_DESIGNS[3]);
  assertEquals(designForScore(250), LEVEL_DESIGNS[4]);
  assertEquals(designForScore(999), LEVEL_DESIGNS[4]);
  assertEquals(designForScore(1_000), LEVEL_DESIGNS[5]);
  assertEquals(designForScore(4_999), LEVEL_DESIGNS[5]);
  assertEquals(designForScore(5_000), LEVEL_DESIGNS[6]);
  assertEquals(designForScore(9_999), LEVEL_DESIGNS[6]);
  assertEquals(designForScore(10_000), designForLevel(7));
  assertEquals(designForScore(99_999), designForLevel(7));
  assertEquals(designForScore(100_000), designForLevel(8));
});

Deno.test("designForLevel は7番以降でスコア桁数に応じてレベルアップする", () => {
  const level7 = designForLevel(7);
  assertEquals(level7.level, 7);
  assertEquals(level7.scoreThreshold, 10_000);
  assertEquals(level7.distribution, "biased");
  assertEquals(level7.forcedGameOver.negativeScore, true);
  assertEquals(level7.forcedGameOver.divisionByZero, true);

  const level8 = designForLevel(8);
  assertEquals(level8.level, 8);
  assertEquals(level8.scoreThreshold, 100_000);
  assertEquals(level8.distribution, "biased");
});

Deno.test("levelForScore は設計レベルを返す", () => {
  assertEquals(levelForScore(0), 0);
  assertEquals(levelForScore(10), 2);
  assertEquals(levelForScore(250), 4);
  assertEquals(levelForScore(1_000), 5);
  assertEquals(levelForScore(5_000), 6);
  assertEquals(levelForScore(10_000), 7);
});

Deno.test("designsForDate はJST日付で有効なルールを選ぶ（週ごとの反映）", () => {
  // Baseline schedule entry is 2020-01-01, so any current/future date uses it.
  const designs = designsForDate(new Date("2026-12-30T12:00:00Z"));
  assertEquals(designs, LEVEL_DESIGNS);
  // A date before the first entry falls back to initial designs.
  assertEquals(designsForDate(new Date("2019-12-31T14:59:59Z")), LEVEL_DESIGNS);
});

Deno.test("designForScore/designForLevel は now で有効なスケジュールを使う", () => {
  // With only the baseline entry, behavior is identical regardless of now.
  const now = new Date("2026-12-30T00:00:00+09:00");
  assertEquals(designForScore(0, now), LEVEL_DESIGNS[0]);
  assertEquals(designForScore(250, now), LEVEL_DESIGNS[4]);
  assertEquals(designForLevel(2, now), LEVEL_DESIGNS[2]);
});

Deno.test("RULE_SCHEDULE は有効日(YYYY-MM-DD)で昇順に評価できるエントリを持つ", () => {
  assertEquals(RULE_SCHEDULE.length >= 1, true);
  for (const entry of RULE_SCHEDULE) {
    assertEquals(/^\d{4}-\d{2}-\d{2}$/.test(entry.effectiveFrom), true);
    assertEquals(entry.designs.length > 0, true);
  }
  // The first entry is the baseline.
  assertEquals(RULE_SCHEDULE[0].effectiveFrom, "2020-01-01");
  assertEquals(RULE_SCHEDULE[0].designs, LEVEL_DESIGNS);
});

Deno.test("週単位スケジュール: effectiveFrom 以降に新ルールが反映される", () => {
  const revised = [
    { ...LEVEL_DESIGNS[0], operators: ["-", "+"] as const },
    ...LEVEL_DESIGNS.slice(1),
  ] as typeof LEVEL_DESIGNS;
  const schedule = [
    { effectiveFrom: "2020-01-01", designs: LEVEL_DESIGNS },
    { effectiveFrom: "2027-01-03", designs: revised }, // next Sunday (JST)
  ];
  // Before effective date: old rules.
  assertEquals(
    designsForDate(new Date("2027-01-02T23:59:59+09:00"), schedule),
    LEVEL_DESIGNS,
  );
  // On/after effective date: new rules apply regardless of deploy timing.
  assertEquals(
    designsForDate(new Date("2027-01-03T00:00:00+09:00"), schedule),
    revised,
  );
  assertEquals(
    designsForDate(new Date("2027-01-05T12:00:00+09:00"), schedule),
    revised,
  );
});

Deno.test("各レベル設計のブロックと強制終了条件を検証する", () => {
  assertEquals(LEVEL_DESIGNS[0].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[0].operators, ["+"]);
  assertEquals(LEVEL_DESIGNS[0].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[0].forcedGameOver.negativeScore, false);
  assertEquals(LEVEL_DESIGNS[0].forcedGameOver.divisionByZero, false);

  assertEquals(LEVEL_DESIGNS[1].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[1].operators, ["+"]);
  assertEquals(LEVEL_DESIGNS[1].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[1].forcedGameOver.negativeScore, false);
  assertEquals(LEVEL_DESIGNS[1].forcedGameOver.divisionByZero, false);

  assertEquals(LEVEL_DESIGNS[2].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[2].operators, ["+", "-"]);
  assertEquals(LEVEL_DESIGNS[2].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[2].forcedGameOver.negativeScore, true);
  assertEquals(LEVEL_DESIGNS[2].forcedGameOver.divisionByZero, false);

  assertEquals(LEVEL_DESIGNS[3].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[3].operators, ["+", "-", "*"]);
  assertEquals(LEVEL_DESIGNS[3].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[3].forcedGameOver.negativeScore, true);
  assertEquals(LEVEL_DESIGNS[3].forcedGameOver.divisionByZero, false);

  assertEquals(LEVEL_DESIGNS[4].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[4].operators, ["+", "-", "*", "/"]);
  assertEquals(LEVEL_DESIGNS[4].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[4].forcedGameOver.negativeScore, true);
  assertEquals(LEVEL_DESIGNS[4].forcedGameOver.divisionByZero, false);

  assertEquals(LEVEL_DESIGNS[5].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[5].operators, ["+", "-", "*", "/"]);
  assertEquals(LEVEL_DESIGNS[5].distribution, "mixed");
  assertEquals(LEVEL_DESIGNS[5].forcedGameOver.negativeScore, true);
  assertEquals(LEVEL_DESIGNS[5].forcedGameOver.divisionByZero, true);

  assertEquals(LEVEL_DESIGNS[6].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(LEVEL_DESIGNS[6].operators, ["+", "-", "*", "/"]);
  assertEquals(LEVEL_DESIGNS[6].distribution, "biased");
  assertEquals(LEVEL_DESIGNS[6].forcedGameOver.negativeScore, true);
  assertEquals(LEVEL_DESIGNS[6].forcedGameOver.divisionByZero, true);
});
