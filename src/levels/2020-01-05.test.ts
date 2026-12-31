import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { DESIGNS as DESIGNS_2020_01_05 } from "./2020-01-05.ts";

Deno.test("2020-01-05 のレベル設計のブロックと強制終了条件を検証する", () => {
  assertEquals(DESIGNS_2020_01_05[0].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[0].operators, ["+"]);
  assertEquals(DESIGNS_2020_01_05[0].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[0].forcedGameOver.negativeScore, false);
  assertEquals(DESIGNS_2020_01_05[0].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS_2020_01_05[1].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[1].operators, ["+"]);
  assertEquals(DESIGNS_2020_01_05[1].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[1].forcedGameOver.negativeScore, false);
  assertEquals(DESIGNS_2020_01_05[1].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS_2020_01_05[2].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[2].operators, ["+", "-"]);
  assertEquals(DESIGNS_2020_01_05[2].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[2].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS_2020_01_05[2].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS_2020_01_05[3].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[3].operators, ["+", "-", "*"]);
  assertEquals(DESIGNS_2020_01_05[3].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[3].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS_2020_01_05[3].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS_2020_01_05[4].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[4].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS_2020_01_05[4].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[4].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS_2020_01_05[4].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS_2020_01_05[5].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[5].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS_2020_01_05[5].distribution, "mixed");
  assertEquals(DESIGNS_2020_01_05[5].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS_2020_01_05[5].forcedGameOver.divisionByZero, true);

  assertEquals(DESIGNS_2020_01_05[6].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS_2020_01_05[6].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS_2020_01_05[6].distribution, "biased");
  assertEquals(DESIGNS_2020_01_05[6].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS_2020_01_05[6].forcedGameOver.divisionByZero, true);
});
