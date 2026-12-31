import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { randomPair } from "../piece.ts";
import { DESIGNS } from "./2020-01-05.ts";

function sequence(values: number[]): () => number {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

Deno.test("2020-01-05 のレベル設計のブロックと強制終了条件を検証する", () => {
  assertEquals(DESIGNS[0].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[0].operators, ["+"]);
  assertEquals(DESIGNS[0].distribution, "mixed");
  assertEquals(DESIGNS[0].forcedGameOver.negativeScore, false);
  assertEquals(DESIGNS[0].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS[1].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[1].operators, ["+"]);
  assertEquals(DESIGNS[1].distribution, "mixed");
  assertEquals(DESIGNS[1].forcedGameOver.negativeScore, false);
  assertEquals(DESIGNS[1].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS[2].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[2].operators, ["+", "-"]);
  assertEquals(DESIGNS[2].distribution, "mixed");
  assertEquals(DESIGNS[2].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS[2].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS[3].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[3].operators, ["+", "-", "*"]);
  assertEquals(DESIGNS[3].distribution, "mixed");
  assertEquals(DESIGNS[3].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS[3].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS[4].digits, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[4].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS[4].distribution, "mixed");
  assertEquals(DESIGNS[4].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS[4].forcedGameOver.divisionByZero, false);

  assertEquals(DESIGNS[5].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[5].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS[5].distribution, "mixed");
  assertEquals(DESIGNS[5].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS[5].forcedGameOver.divisionByZero, true);

  assertEquals(DESIGNS[6].digits, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(DESIGNS[6].operators, ["+", "-", "*", "/"]);
  assertEquals(DESIGNS[6].distribution, "biased");
  assertEquals(DESIGNS[6].forcedGameOver.negativeScore, true);
  assertEquals(DESIGNS[6].forcedGameOver.divisionByZero, true);
});


Deno.test("2020-01-05: レベル0〜5のペアは数字2個または数字と記号の組み合わせになる", () => {
  for (let level = 0; level <= 5; level++) {
    const design = DESIGNS[level];

    const numberPair = randomPair(sequence([0.1, 0.4, 0.4]), design);
    assertEquals(
      [numberPair.pivot.kind, numberPair.secondary.kind],
      ["num", "num"],
    );

    const mixedPair = randomPair(sequence([0.5, 0.4, 0.4, 0.4]), design);
    assertEquals(
      [mixedPair.pivot.kind, mixedPair.secondary.kind].sort(),
      ["num", "op"],
    );
  }
});

Deno.test("2020-01-05: レベル0〜5は数字と記号が2:1の割合で出現する", () => {
  for (let level = 0; level <= 5; level++) {
    const design = DESIGNS[level];
    let numbers = 0;
    let operators = 0;

    for (let i = 0; i < 300; i++) {
      const composition = i % 3 === 0 ? 0.1 : 0.5;
      const pair = randomPair(sequence([composition, 0.4, 0.4, 0.4]), design);
      for (const block of [pair.pivot, pair.secondary]) {
        if (block.kind === "num") numbers++;
        else operators++;
      }
    }

    assertEquals(numbers, 400);
    assertEquals(operators, 200);
    assertEquals(numbers, operators * 2);
  }
});

Deno.test("2020-01-05: レベル6以降のペアは同種ブロックに偏る", () => {
  const design = DESIGNS[6];

  const numberPair = randomPair(sequence([0.25, 0.4, 0.4]), design);
  assertEquals(
    [numberPair.pivot.kind, numberPair.secondary.kind],
    ["num", "num"],
  );

  const operatorPair = randomPair(sequence([0.75, 0.4, 0.4]), design);
  assertEquals(
    [operatorPair.pivot.kind, operatorPair.secondary.kind],
    ["op", "op"],
  );
});
