import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Board } from "./board.ts";
import { num, op } from "./piece.ts";
import { findFormulas, hasDivisionByZero, totalFormulaScore, totalQuadraticScore, isPermanentlyUnclearable } from "./formula.ts";
import { Quadratic } from "./quadratic.ts";
import { rational } from "./rational.ts";

Deno.test("横方向の 数字 演算子 数字 を検出して評価する", () => {
  const board = new Board(5, 3);
  board.placeBlocks([
    { x: 0, y: 1, block: num(1) },
    { x: 1, y: 1, block: op("+") },
    { x: 2, y: 1, block: num(3) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].result, 4);
  assertEquals(totalFormulaScore(m), 4);
});

Deno.test("縦方向も検出し、連続する数式はそれぞれ評価して合算する", () => {
  const board = new Board(5, 3);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 0, block: op("+") },
    { x: 2, y: 0, block: num(2) },
    { x: 3, y: 0, block: op("*") },
    { x: 4, y: 0, block: num(3) },
  ]);
  const m = findFormulas(board);
  assertEquals(totalFormulaScore(m), 3 + 6);
});

Deno.test("引き算の負の結果はそのままスコアに足す（減算になる）", () => {
  const board = new Board(5, 3);
  board.placeBlocks([
    { x: 0, y: 0, block: num(3) },
    { x: 1, y: 0, block: op("-") },
    { x: 2, y: 0, block: num(7) },
  ]);
  assertEquals(totalFormulaScore(findFormulas(board)), -4);
});

Deno.test("掛け算と割り算を評価する", () => {
  const board = new Board(5, 4);
  board.placeBlocks([
    { x: 0, y: 0, block: num(2) },
    { x: 1, y: 0, block: op("*") },
    { x: 2, y: 0, block: num(4) },
  ]);
  assertEquals(findFormulas(board)[0].result, 8);

  board.placeBlocks([
    { x: 0, y: 2, block: num(5) },
    { x: 1, y: 2, block: op("/") },
    { x: 2, y: 2, block: num(2) },
  ]);
  const div = findFormulas(board).find((m) => m.cells[0].y === 2);
  assertEquals(div?.result, 2.5);
});

Deno.test("縦方向の数式を検出する", () => {
  const board = new Board(3, 5);
  board.placeBlocks([
    { x: 1, y: 0, block: num(2) },
    { x: 1, y: 1, block: op("+") },
    { x: 1, y: 2, block: num(6) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].result, 8);
  assertEquals(m[0].cells, [
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 1, y: 2 },
  ]);
});

Deno.test("bottom-row adjacent operators are permanently unerasable", () => {
  const board = new Board(8, 10);
  board.placeBlocks([
    { x: 3, y: 9, block: op("+") },
    { x: 4, y: 9, block: op("-") },
  ]);
  assertEquals(isPermanentlyUnclearable(board, 3, 9), true);
  assertEquals(isPermanentlyUnclearable(board, 4, 9), true);
});

Deno.test("bottom-row N O N is erasable", () => {
  const board = new Board(8, 10);
  board.placeBlocks([
    { x: 2, y: 9, block: num(1) },
    { x: 3, y: 9, block: op("+") },
    { x: 4, y: 9, block: num(5) },
  ]);
  assertEquals(isPermanentlyUnclearable(board, 3, 9), false);
});

Deno.test("non-bottom row is never marked permanently unerasable", () => {
  const board = new Board(8, 10);
  board.placeBlocks([
    { x: 3, y: 8, block: op("*") },
    { x: 4, y: 8, block: op("/") },
  ]);
  assertEquals(isPermanentlyUnclearable(board, 3, 8), false);
  assertEquals(isPermanentlyUnclearable(board, 4, 8), false);
});

Deno.test("bottom-row 1 + ÷ 4 → only the two operators are permanently unerasable", () => {
  const board = new Board(8, 10);
  board.placeBlocks([
    { x: 2, y: 9, block: num(1) },
    { x: 3, y: 9, block: op("+") },
    { x: 4, y: 9, block: op("/") },
    { x: 5, y: 9, block: num(4) },
  ]);

  // 数字は消せる可能性あり
  assertEquals(isPermanentlyUnclearable(board, 2, 9), false); // 1
  assertEquals(isPermanentlyUnclearable(board, 5, 9), false); // 4

  // 隣り合った演算子は永久に消せない
  assertEquals(isPermanentlyUnclearable(board, 3, 9), true);  // +
  assertEquals(isPermanentlyUnclearable(board, 4, 9), true);  // ÷
});

Deno.test("bottom-row single operator with empty sides is erasable", () => {
  const board = new Board(8, 10);
  board.placeBlocks([
    { x: 3, y: 9, block: op("+") },
  ]);
  assertEquals(isPermanentlyUnclearable(board, 3, 9), false);
});

Deno.test("斜め(右下がり)の数式を検出する", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 1, block: op("+") },
    { x: 2, y: 2, block: num(3) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].diagonal, true);
  assertEquals(m[0].rational, rational(4));
  assertEquals(m[0].result, 4 * Math.SQRT2);
});

Deno.test("斜め(右上がり)の数式を検出する", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 2, block: num(2) },
    { x: 1, y: 1, block: op("*") },
    { x: 2, y: 0, block: num(4) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].diagonal, true);
  assertEquals(m[0].result, 8 * Math.SQRT2);
});

Deno.test("斜めスコアはQ(sqrt(2))でsqrt2係数に加算される", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 1, block: op("+") },
    { x: 2, y: 2, block: num(3) },
  ]);
  const total = totalQuadraticScore(findFormulas(board));
  assertEquals(total.a, rational(0));
  assertEquals(total.b, rational(4));
  assertEquals(total.toNumber(), 4 * Math.SQRT2);
});

Deno.test("縦横と斜めの合算は a+b*sqrt(2) で保持される", () => {
  const board = new Board(6, 6);
  // horizontal: 1+2 = 3
  board.placeBlocks([
    { x: 0, y: 5, block: num(1) },
    { x: 1, y: 5, block: op("+") },
    { x: 2, y: 5, block: num(2) },
  ]);
  // diagonal: 3*3 = 9 -> 9*sqrt2
  board.placeBlocks([
    { x: 0, y: 0, block: num(3) },
    { x: 1, y: 1, block: op("*") },
    { x: 2, y: 2, block: num(3) },
  ]);
  const total = totalQuadraticScore(findFormulas(board));
  assertEquals(total.a, rational(3));
  assertEquals(total.b, rational(9));
});


Deno.test("斜めのゼロ除算も hasDivisionByZero で検出される", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 0, block: num(1) },
    { x: 1, y: 1, block: op("/") },
    { x: 2, y: 2, block: num(0) },
  ]);
  assertEquals(findFormulas(board).length, 0);
  assertEquals(hasDivisionByZero(board), true);
});

Deno.test("斜め左下方向は右上端から読む（引き算の向き）", () => {
  const board = new Board(5, 5);
  board.placeBlocks([
    { x: 0, y: 2, block: num(3) },
    { x: 1, y: 1, block: op("-") },
    { x: 2, y: 0, block: num(7) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].diagonal, true);
  // Canonical down-left reading starts at top-right: 7 - 3 = 4
  assertEquals(totalQuadraticScore(m), Quadratic.of(rational(0), rational(4)));
});

Deno.test("斜めスコアが負の場合もQ(sqrt(2))で厳密に負になる", () => {
  const board = new Board(8, 10);
  // Bottom-left corner diagonal (5,7)-(6,8)-(7,9): 2 - 7 = -5 -> -5√2
  board.placeBlocks([
    { x: 5, y: 7, block: num(2) },
    { x: 6, y: 8, block: op("-") },
    { x: 7, y: 9, block: num(7) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].diagonal, true);
  assertEquals(m[0].rational, rational(-5));
  const total = totalQuadraticScore(m);
  assertEquals(total, Quadratic.of(rational(0), rational(-5)));
  assertEquals(total.isNegative(), true);
  assertEquals(total.toNumber(), -5 * Math.SQRT2);
});

Deno.test("盤面端の短い対角線や非正方盤でも斜め検出は漏れ・重複・範囲外参照をしない", () => {
  const board = new Board(4, 3);
  // On a 4x3 board, down-left diagonals span s = x + y in [2, 3].
  // s = 2 gives (2,0),(1,1),(0,2) (empty); s = 3 gives (3,0),(2,1),(1,2) -> 9+9=18.
  board.placeBlocks([
    { x: 3, y: 0, block: num(9) },
    { x: 2, y: 1, block: op("+") },
    { x: 1, y: 2, block: num(9) },
  ]);
  const m = findFormulas(board);
  assertEquals(m.length, 1);
  assertEquals(m[0].cells, [{ x: 3, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 2 }]);
  assertEquals(totalQuadraticScore(m), Quadratic.of(rational(0), rational(18)));
});
