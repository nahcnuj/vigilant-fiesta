import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { designForScore, levelForScore } from "./level-design.ts";
const BASELINE_NOW = new Date("2026-12-30T12:00:00+09:00");

Deno.test("designForScore はスコア帯ごとにレベルデザインを返す", () => {
  assertEquals(designForScore(0, BASELINE_NOW).level, 0);
  assertEquals(designForScore(1, BASELINE_NOW).level, 1);
  assertEquals(designForScore(9, BASELINE_NOW).level, 1);
  assertEquals(designForScore(10, BASELINE_NOW).level, 2);
  assertEquals(designForScore(49, BASELINE_NOW).level, 2);
  assertEquals(designForScore(50, BASELINE_NOW).level, 3);
  assertEquals(designForScore(249, BASELINE_NOW).level, 3);
  assertEquals(designForScore(250, BASELINE_NOW).level, 4);
  assertEquals(designForScore(999, BASELINE_NOW).level, 4);
  assertEquals(designForScore(1_000, BASELINE_NOW).level, 5);
  assertEquals(designForScore(4_999, BASELINE_NOW).level, 5);
  assertEquals(designForScore(5_000, BASELINE_NOW).level, 6);
  assertEquals(designForScore(9_999, BASELINE_NOW).level, 6);
  assertEquals(designForScore(10_000, BASELINE_NOW).level, 7);
  assertEquals(designForScore(99_999, BASELINE_NOW).level, 7);
  assertEquals(designForScore(100_000, BASELINE_NOW).level, 8);
});

Deno.test("designForScore は7番以降でスコア桁数に応じてレベルアップする", () => {
  const level7 = designForScore(10_000, BASELINE_NOW);
  assertEquals(level7.level, 7);
  assertEquals(level7.scoreThreshold, 10_000);
  assertEquals(level7.distribution, "biased");
  assertEquals(level7.forcedGameOver.negativeScore, true);
  assertEquals(level7.forcedGameOver.divisionByZero, true);

  const level8 = designForScore(100_000, BASELINE_NOW);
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

Deno.test("designForScore はJST日付で有効なルールを選ぶ（週ごとの反映）", () => {
  // Baseline schedule entry is 2020-01-05 (Sunday). Any current/future date uses it.
  const d = designForScore(0, new Date("2026-12-30T12:00:00Z"));
  assertEquals(d.operators, ["+"]);
  assertEquals(d.level, 0);
  // A date before the first entry falls back to the baseline designs.
  const before = designForScore(0, new Date("2019-12-31T14:59:59Z"));
  assertEquals(before.operators, ["+"]);
});

Deno.test("各レベル設計のブロックと強制終了条件を検証する", () => {
  const d0 = designForScore(0, BASELINE_NOW);
  assertEquals(d0.digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d0.operators, ["+"]);
  assertEquals(d0.distribution, "mixed");
  assertEquals(d0.forcedGameOver.negativeScore, false);
  assertEquals(d0.forcedGameOver.divisionByZero, false);

  const d1 = designForScore(1, BASELINE_NOW);
  assertEquals(d1.digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d1.operators, ["+"]);
  assertEquals(d1.distribution, "mixed");
  assertEquals(d1.forcedGameOver.negativeScore, false);
  assertEquals(d1.forcedGameOver.divisionByZero, false);

  const d2 = designForScore(10, BASELINE_NOW);
  assertEquals(d2.digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d2.operators, ["+", "-"]);
  assertEquals(d2.distribution, "mixed");
  assertEquals(d2.forcedGameOver.negativeScore, true);
  assertEquals(d2.forcedGameOver.divisionByZero, false);

  const d3 = designForScore(50, BASELINE_NOW);
  assertEquals(d3.digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d3.operators, ["+", "-", "*"]);
  assertEquals(d3.distribution, "mixed");
  assertEquals(d3.forcedGameOver.negativeScore, true);
  assertEquals(d3.forcedGameOver.divisionByZero, false);

  const d4 = designForScore(250, BASELINE_NOW);
  assertEquals(d4.digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d4.operators, ["+", "-", "*", "/"]);
  assertEquals(d4.distribution, "mixed");
  assertEquals(d4.forcedGameOver.negativeScore, true);
  assertEquals(d4.forcedGameOver.divisionByZero, false);

  const d5 = designForScore(1_000, BASELINE_NOW);
  assertEquals(d5.digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d5.operators, ["+", "-", "*", "/"]);
  assertEquals(d5.distribution, "mixed");
  assertEquals(d5.forcedGameOver.negativeScore, true);
  assertEquals(d5.forcedGameOver.divisionByZero, true);

  const d6 = designForScore(5_000, BASELINE_NOW);
  assertEquals(d6.digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(d6.operators, ["+", "-", "*", "/"]);
  assertEquals(d6.distribution, "biased");
  assertEquals(d6.forcedGameOver.negativeScore, true);
  assertEquals(d6.forcedGameOver.divisionByZero, true);
});
