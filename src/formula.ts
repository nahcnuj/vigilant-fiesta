import type { Block, Digit, Operator } from "./piece.ts";
import type { Board } from "./board.ts";
import { Rational, rational } from "./rational.ts";
import { Quadratic } from "./quadratic.ts";

export interface FormulaMatch {
  cells: { x: number; y: number }[];
  /** Numeric approximation of the score contribution (diagonal applies sqrt(2)). */
  result: number;
  /** Exact rational value of the formula (before diagonal bonus). */
  rational: Rational;
  /** True when the formula lies on a diagonal (score contribution is rational * sqrt(2)). */
  diagonal: boolean;
}

function evalOp(a: Digit, op: Operator, b: Digit): Rational {
  const A = rational(a);
  const B = rational(b);
  switch (op) {
    case "+":
      return A.add(B);
    case "-":
      return A.sub(B);
    case "*":
      return A.mul(B);
    case "/":
      // Division by zero is non-finite and excluded by isFinite() below.
      return B.isZero() ? Rational.nonFinite() : A.div(B);
  }
}

function isNum(c: Block | null): c is { kind: "num"; value: Digit } {
  return c !== null && c.kind === "num";
}

function isOp(c: Block | null): c is { kind: "op"; value: Operator } {
  return c !== null && c.kind === "op";
}

type CellAt = (x: number, y: number) => Block | null;

type Coord = { x: number; y: number };
type Triple = [Coord, Coord, Coord];

/** Enumerate every digit·op·digit candidate along the 4 forward axes. */
function forEachTriple(
  w: number,
  h: number,
  visit: (cells: Triple, diagonal: boolean) => void,
): void {
  // Horizontal (→)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x + 2 < w; x++) {
      visit([{ x, y }, { x: x + 1, y }, { x: x + 2, y }], false);
    }
  }
  // Vertical (↓)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y + 2 < h; y++) {
      visit([{ x, y }, { x, y: y + 1 }, { x, y: y + 2 }], false);
    }
  }
  // Diagonal down-right (↘): each line has constant x - y = k.
  for (let k = -(h - 3); k <= w - 3; k++) {
    const x0 = Math.max(0, k);
    const y0 = x0 - k;
    const len = Math.min(w - x0, h - y0);
    for (let i = 0; i + 2 < len; i++) {
      visit([
        { x: x0 + i, y: y0 + i },
        { x: x0 + i + 1, y: y0 + i + 1 },
        { x: x0 + i + 2, y: y0 + i + 2 },
      ], true);
    }
  }
  // Diagonal down-left (↙): each line has constant x + y = s.
  for (let s = 2; s <= (w - 1) + (h - 1) - 2; s++) {
    const x0 = Math.min(w - 1, s);
    const y0 = s - x0;
    const len = Math.min(x0 + 1, h - y0);
    for (let i = 0; i + 2 < len; i++) {
      visit([
        { x: x0 - i, y: y0 + i },
        { x: x0 - i - 1, y: y0 + i + 1 },
        { x: x0 - i - 2, y: y0 + i + 2 },
      ], true);
    }
  }
}

export function findFormulas(board: Board): FormulaMatch[] {
  const matches: FormulaMatch[] = [];
  const grid = board.getGrid();
  const cellAt: CellAt = (x, y) => grid[y][x];

  forEachTriple(board.width, board.height, (cells, diagonal) => {
    const [c0, c1, c2] = cells;
    const a = cellAt(c0.x, c0.y);
    const o = cellAt(c1.x, c1.y);
    const b = cellAt(c2.x, c2.y);
    if (isNum(a) && isOp(o) && isNum(b)) {
      const result = evalOp(a.value, o.value, b.value);
      if (result.isFinite()) {
        const contribution = diagonal
          ? result.toNumber() * Math.SQRT2
          : result.toNumber();
        matches.push({
          cells,
          result: contribution,
          rational: result,
          diagonal,
        });
      }
    }
  });

  return matches;
}

export function hasDivisionByZero(board: Board): boolean {
  const grid = board.getGrid();
  const cellAt: CellAt = (x, y) => grid[y][x];

  let found = false;
  forEachTriple(board.width, board.height, (cells) => {
    if (found) return;
    const [c0, c1, c2] = cells;
    const a = cellAt(c0.x, c0.y);
    const o = cellAt(c1.x, c1.y);
    const b = cellAt(c2.x, c2.y);
    if (
      isNum(a) && isOp(o) && isNum(b) &&
      o.value === "/" && b.value === 0
    ) {
      found = true;
    }
  });
  return found;
}

export function totalFormulaScore(matches: FormulaMatch[]): number {
  return matches.reduce((s, m) => s + m.result, 0);
}

/** Exact rational sum of matched formulas, without floating-point rounding. */
export function totalRationalScore(matches: FormulaMatch[]): Rational {
  return matches.reduce((s, m) => s.add(m.rational), Rational.zero());
}

/**
 * Exact score contribution in Q(sqrt(2)).
 * Orthogonal formulas contribute their rational value; diagonal formulas
 * contribute rational * sqrt(2).
 */
export function totalQuadraticScore(matches: FormulaMatch[]): Quadratic {
  return matches.reduce((s, m) => {
    const term = m.diagonal ? Quadratic.sqrt2Times(m.rational) : Quadratic.fromRational(m.rational);
    return s.add(term);
  }, Quadratic.zero());
}

/**
 * 「どうやっても」消せないブロックか？
 * 一番下の行の演算子で、左右のどちらか一方でも
 * すでに演算子が入っていて数字になれない場合 → true
 */
export function isPermanentlyUnclearable(
  board: Board,
  x: number,
  y: number,
): boolean {
  if (y !== board.height - 1) return false;

  const cell = board.get(x, y);
  if (cell === null || cell.kind !== "op") return false;

  const left = x > 0 ? board.get(x - 1, y) : null;
  const right = x < board.width - 1 ? board.get(x + 1, y) : null;

  // 数字になれるか？（空き or すでに数字）
  const leftOk = left === null || left.kind === "num";
  const rightOk = right === null || right.kind === "num";

  // 両方とも数字になれる場合だけ消せる可能性あり
  return !(leftOk && rightOk);
}
