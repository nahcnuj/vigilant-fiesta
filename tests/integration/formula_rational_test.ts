/** Integration: Board + piece + formula + rational exact scoring. */
import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Board } from "../../src/board.ts";
import { num, op } from "../../src/piece.ts";
import {
  findFormulas,
  hasDivisionByZero,
  totalRationalScore,
} from "../../src/formula.ts";
import { rational } from "../../src/rational.ts";

Deno.test("割り算の結果は小数に丸めず rational に厳密な分数を保持する", () => {
  const board = new Board(5, 3);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 0, block: op("/") },
    { x: 2, y: 0, block: num(3) },
    { x: 0, y: 2, block: num(5) },
    { x: 1, y: 2, block: op("/") },
    { x: 2, y: 2, block: num(2) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 2);
  assertEquals(m[0].rational, rational(1, 3));
  assertEquals(m[1].rational, rational(5, 2));
  assertEquals(m[0].result, 1 / 3);
  assertEquals(m[1].result, 2.5);
});

Deno.test("四則演算の rational は既約分数で得られる", () => {
  const board = new Board(8, 4);
  board.placeBlocks([
    { x: 0, y: 0, block: num(6) },
    { x: 1, y: 0, block: op("/") },
    { x: 2, y: 0, block: num(8) },
    { x: 0, y: 2, block: num(3) },
    { x: 1, y: 2, block: op("-") },
    { x: 2, y: 2, block: num(7) },
  ]);
  const m = findFormulas(board);
  assertEquals(m[0].rational, rational(3, 4));
  assertEquals(m[1].rational, rational(-4));
});

Deno.test("totalRationalScore は浮動小数点誤差なく厳密に合計する", () => {
  const board = new Board(8, 3);
  for (const y of [0, 1, 2]) {
    board.placeBlocks([
      { x: 0, y, block: num(1) },
      { x: 1, y, block: op("/") },
      { x: 2, y, block: num(3) },
    ]);
  }
  const m = findFormulas(board);
  // 3 horizontal (1/3 each) + 1 down-right (1/3) + 1 down-left (3/1) = 13/3
  assertEquals(totalRationalScore(m), rational(13, 3));
  assertEquals(totalRationalScore(m).toFractionString(), "13/3");
  assertEquals(totalRationalScore([]), rational(0));
});

Deno.test("ゼロ除算は数式検出から除外され、hasDivisionByZero で検出される", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 0, block: op("/") },
    { x: 2, y: 0, block: num(0) },
    { x: 0, y: 2, block: num(5) },
    { x: 1, y: 2, block: op("/") },
    { x: 2, y: 2, block: num(2) },
  ]);
  const matches = findFormulas(board);
  assertEquals(matches.length, 1);
  assertEquals(matches[0].rational, rational(5, 2));
  assertEquals(totalRationalScore(matches), rational(5, 2));
  assertEquals(hasDivisionByZero(board), true);
});
