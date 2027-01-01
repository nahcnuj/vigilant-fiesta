import { Board, type Cell } from "./board.ts";
import { designForScore, type LevelDesign } from "./level-design.ts";
import { type Block, FallingPair, type PairView, randomPair } from "./piece.ts";
import {
  findFormulas,
  hasDivisionByZero,
  isPermanentlyUnclearable,
  totalQuadraticScore,
} from "./formula.ts";
import { spawnColumn } from "./spawn.ts";
import { Rational } from "./rational.ts";
import { Quadratic } from "./quadratic.ts";

export interface Position {
  x: number;
  y: number;
}

export type GameEvent =
  | { type: "moved" }
  | { type: "rotated" }
  | { type: "locked" }
  | {
    type: "cleared";
    /** Numeric approximation (legacy consumers, play log). */
    scoreDelta: number;
    /** Exact score delta in Q(sqrt(2)) for score popup/HUD. */
    scoreQuadratic: Quadratic;
    /** Exact rational delta (non-diagonal total) for backward-compatible consumers. */
    scoreRational: Rational;
    /** Blocks that vanished, captured before gravity (for clear effects). */
    cells: { x: number; y: number; block: Block }[];
  }
  | { type: "levelup"; level: number }
  | { type: "gameover" };

export interface GameOptions {
  /** Deterministic current / next pairs (tests). */
  current?: FallingPair;
  next?: FallingPair;
  /** Initial pivot position (tests); defaults to spawn. */
  position?: Position;
  rng?: () => number;
  design?: LevelDesign;
  /** Date used to select the effective weekly rule set (defaults to now). */
  now?: Date;
  onEvent?: (ev: GameEvent) => void;
}

/** Mutable play session: falling pairs, placement, formulas, score. */
export class Game {
  readonly #board: Board;
  #current: FallingPair;
  #next: FallingPair;
  #position: Position;
  #score: Quadratic = Quadratic.zero();
  #design: LevelDesign;
  #level = 0;
  #gameOver = false;
  readonly #rng: () => number;
  readonly #now: Date;
  readonly #onEvent?: (ev: GameEvent) => void;

  constructor(
    public readonly width = 8,
    public readonly height = 10,
    options: GameOptions = {},
  ) {
    this.#rng = options.rng ?? Math.random;
    this.#onEvent = options.onEvent;
    this.#now = options.now ?? new Date();
    this.#design = options.design ?? designForScore(0, this.#now);
    this.#level = this.#design.level;
    this.#board = new Board(width, height);
    // Clone option pairs so external rotateCW cannot mutate session orientation.
    this.#current = options.current?.clone() ??
      randomPair(this.#rng, this.#design);
    this.#next = options.next?.clone() ?? randomPair(this.#rng, this.#design);
    this.#position = options.position
      ? { ...options.position }
      : this.spawnPosition();
    if (!this.#board.canPlaceBlocks(this.cellsAt())) {
      this.#gameOver = true;
      this.#onEvent?.({ type: "gameover" });
    }
  }

  /** Read-only pair view (no rotate mutators). */
  get current(): PairView {
    return this.#current.asView();
  }

  get next(): PairView {
    return this.#next.asView();
  }

  /** Snapshot of pivot position (reassignment / mutation of fields has no effect). */
  get position(): Position {
    return { ...this.#position };
  }

  /** Numeric score (approximate; diagonal bonuses include sqrt(2)). */
  get score(): number {
    return this.#score.toNumber();
  }

  /** Exact score in Q(sqrt(2)). */
  get scoreQuadratic(): Quadratic {
    return this.#score;
  }

  /** Backward-compatible rational component (a in a + b*sqrt(2)). */
  get scoreRational(): Rational {
    return this.#score.a;
  }

  get level(): number {
    return this.#level;
  }

  get isGameOver(): boolean {
    return this.#gameOver;
  }

  getGrid(): Cell[][] {
    return this.#board.getGrid();
  }

  getCell(x: number, y: number): Cell {
    return this.#board.get(x, y);
  }

  /** Domain rule for permanently unclearable cells (for paint styling). */
  isDeadCell(x: number, y: number): boolean {
    return isPermanentlyUnclearable(this.#board, x, y);
  }

  /**
   * Seed the field for tests / fixtures. Enforces placement invariants.
   * Does not affect the falling pair.
   */
  seedBlocks(cells: { x: number; y: number; block: Block }[]): void {
    this.#board.placeBlocks(cells);
  }

  private spawnPosition(): Position {
    return { x: spawnColumn(this.width), y: 0 };
  }

  private cellsAt(pos = this.#position, pair = this.#current) {
    return pair.blocksAt(pos.x, pos.y);
  }

  private emitGameOver(): void {
    if (this.#gameOver) return;
    this.#gameOver = true;
    this.#onEvent?.({ type: "gameover" });
  }

  private refreshDesign(): void {
    // `now` is fixed at game start so a rule revision scheduled for a later
    // week never takes effect mid-session (only from the next play/week).
    const next = designForScore(this.score, this.#now);
    if (next.level <= this.#design.level) return;
    this.#design = next;
    const prevLevel = this.#level;
    this.#level = next.level;
    if (this.#level > prevLevel) {
      this.#onEvent?.({ type: "levelup", level: this.#level });
    }
  }

  tick(): void {
    if (this.#gameOver) return;
    if (!this.#board.canPlaceBlocks(this.cellsAt())) {
      this.emitGameOver();
      return;
    }
    if (!this.tryMove(0, 1)) {
      this.lockAndResolve();
    }
  }

  tryMove(dx: number, dy: number): boolean {
    const nx = this.#position.x + dx;
    const ny = this.#position.y + dy;
    if (this.#board.canPlaceBlocks(this.cellsAt({ x: nx, y: ny }))) {
      this.#position = { x: nx, y: ny };
      if (dy === 0 && dx !== 0) this.#onEvent?.({ type: "moved" });
      return true;
    }
    return false;
  }

  moveLeft(): void {
    this.tryMove(-1, 0);
  }
  moveRight(): void {
    this.tryMove(1, 0);
  }

  /** Requirements: ↓ rotates 90° clockwise. */
  rotateCW(): void {
    this.#current.rotateCW();
    if (!this.#board.canPlaceBlocks(this.cellsAt())) {
      this.#current.rotateCCW();
      return;
    }
    this.#onEvent?.({ type: "rotated" });
  }

  /** Requirements: ↑ hard drop. */
  hardDrop(): void {
    if (this.#gameOver) return;
    if (!this.#board.canPlaceBlocks(this.cellsAt())) {
      this.emitGameOver();
      return;
    }
    let dropGuard = 0;
    while (dropGuard < this.height + 2 && this.tryMove(0, 1)) {
      dropGuard++;
    }
    this.lockAndResolve();
  }

  private lockAndResolve(): void {
    this.#onEvent?.({ type: "locked" });
    this.#board.placeBlocks(this.cellsAt());
    this.#board.applyGravity();
    this.resolveFormulas();
    this.spawnNext();
  }

  /** Clear formulas, apply gravity, repeat until stable; update score/level. */
  private resolveFormulas(): void {
    const maxTimeMs = 200;
    const startTime = performance.now();
    for (let guard = 0; guard < 50; guard++) {
      const elapsed = performance.now() - startTime;
      if (elapsed > maxTimeMs) break;
      const matches = findFormulas(this.#board);
      if (
        this.#design.forcedGameOver.divisionByZero &&
        hasDivisionByZero(this.#board)
      ) {
        this.emitGameOver();
        return;
      }
      if (matches.length === 0) break;
      const delta = totalQuadraticScore(matches);
      this.#score = this.#score.add(delta);
      const cleared = new Map<string, { x: number; y: number; block: Block }>();
      for (const m of matches) {
        for (const c of m.cells) {
          const block = this.#board.get(c.x, c.y);
          if (block) cleared.set(`${c.x},${c.y}`, { ...c, block });
        }
      }
      if (cleared.size === 0) break;
      const clearedCells = [...cleared.values()];
      this.#onEvent?.({
        type: "cleared",
        scoreDelta: delta.toNumber(),
        scoreQuadratic: delta,
        scoreRational: delta.a,
        cells: clearedCells,
      });
      this.refreshDesign();
      if (
        this.#design.forcedGameOver.negativeScore && this.#score.isNegative()
      ) {
        this.emitGameOver();
        return;
      }
      this.#board.clearCells(clearedCells);
      this.#board.applyGravity();
    }
  }

  private spawnNext(): void {
    this.#current = this.#next;
    this.#next = randomPair(this.#rng, this.#design);
    this.#position = this.spawnPosition();
    if (!this.#board.canPlaceBlocks(this.cellsAt())) {
      this.emitGameOver();
    }
  }
}

export type { Block };
