import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Game, type GameEvent } from "./game.ts";
import { FallingPair, num, op } from "./piece.ts";
import { designForScore } from "./level-design.ts";
import { rational } from "./rational.ts";
import { Quadratic } from "./quadratic.ts";

function pair(
  a: ReturnType<typeof num> | ReturnType<typeof op>,
  b: ReturnType<typeof num> | ReturnType<typeof op>,
) {
  return new FallingPair(a, b);
}

Deno.test("1 tick でペアが1マス落下する", () => {
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  const y = game.position.y;
  game.tick();
  assertEquals(game.position.y, y + 1);
});

Deno.test("接地すると盤に固定され next が current になる", () => {
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(5), op("+")),
  });
  game.hardDrop();
  assertEquals(game.current.pivot, num(5));
  assertEquals(game.current.secondary, op("+"));
  const filled = game.getGrid().some((row) => row.some((c) => c !== null));
  assert(filled);
});

Deno.test("数式が揃うと消えスコアが増える", () => {
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(1), num(1)),
  });
  // 盤面に 1 +  を置き、落下で 3 を置く… ペアは2個なので事前配置で 1 + 3
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("+") },
    { x: 2, y: 9, block: num(3) },
  ]);
  // 強制 resolve: hardDrop の lock で formula 解決
  // すでに数式があるので、何かロックすれば resolveFormulas が走る
  game.hardDrop();
  assertEquals(game.score >= 4, true);
  // 1+3 のセルは消えている
  assertEquals(game.getCell(0, 9), null);
});

Deno.test("割り算のスコアは有理数として加算される（浮動小数点にしない）", () => {
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(1), num(1)),
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("/") },
    { x: 2, y: 9, block: num(3) },
  ]);
  game.hardDrop();
  assertEquals(game.scoreRational, rational(1, 3));
  assertEquals(game.score, 1 / 3);
  assertEquals(typeof game.score, "number");
});

Deno.test("分数スコアの合算は浮動小数点誤差なく厳密に行われる", () => {
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(1), num(1)),
  });
  for (const y of [7, 8, 9]) {
    game.seedBlocks([
      { x: 0, y, block: num(1) },
      { x: 1, y, block: op("/") },
      { x: 2, y, block: num(3) },
    ]);
  }
  game.hardDrop();
  // horizontal: 1/3 + 1/3 + 1/3 = 1
  // diagonal: 1/3 (down-right) + 3/1 (down-left) = 10/3, as sqrt(2) bonus
  assertEquals(game.scoreQuadratic.a, rational(1));
  assertEquals(game.scoreQuadratic.b, rational(10, 3));
  assertEquals(game.scoreRational, rational(1));
  assertEquals(game.score, 1 + (10 / 3) * Math.SQRT2);
});

Deno.test("負のスコアも有理数として保持される", () => {
  const game = new Game(8, 10, {
    design: designForScore(0, new Date("2026-12-30T12:00:00+09:00")),
    current: pair(num(9), num(9)),
    next: pair(num(1), num(1)),
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(3) },
    { x: 1, y: 9, block: op("-") },
    { x: 2, y: 9, block: num(7) },
  ]);
  game.hardDrop();
  assertEquals(game.scoreRational, rational(-4));
  assertEquals(game.score, -4);
});

Deno.test("出現位置に置けないとゲームオーバー", () => {
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  // 盤を埋める（lock 後の重力で上方が空かないようにする）
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 8; x++) {
      game.seedBlocks([{ x, y, block: num(1) }]);
    }
  }
  game.hardDrop();
  assert(game.isGameOver);
});

Deno.test("左右に移動でき、壁では動かない", () => {
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  const x0 = game.position.x;
  game.moveRight();
  assertEquals(game.position.x, x0 + 1);
  game.moveLeft();
  assertEquals(game.position.x, x0);
  for (let i = 0; i < 20; i++) game.moveLeft();
  const atWall = game.position.x;
  game.moveLeft();
  assertEquals(game.position.x, atWall);
});

Deno.test("回転でき、衝突時は向きが戻る", () => {
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  game.rotateCW();
  assertEquals(game.current.orientation, 1);

  // 左端に寄せて CW（secondary が左へ）→ 場外で戻る
  const blocked = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  for (let i = 0; i < 20; i++) blocked.moveLeft();
  blocked.rotateCW();
  assertEquals(blocked.current.orientation, 0);
});

Deno.test("ゲームオーバー後は tick / hardDrop が状態を変えない", () => {
  // 高さ 1 では縦並びペアが置けず即ゲームオーバー
  const game = new Game(8, 1, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
  });
  assert(game.isGameOver);
  const score = game.score;
  game.tick();
  game.hardDrop();
  assertEquals(game.score, score);
  assert(game.isGameOver);
});

Deno.test("tick で接地すると固定される", () => {
  const game = new Game(8, 4, {
    current: pair(num(1), num(2)),
    next: pair(num(5), num(6)),
  });
  // 縦向き: pivot と secondary が y と y+1。底付近まで落とす
  while (!game.isGameOver && game.current.pivot.value === 1) {
    game.tick();
  }
  assertEquals(game.current.pivot, num(5));
});

Deno.test("スコア 250 ごとにレベルが上がる", () => {
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(1), num(1)),
  });
  // 5*5=25 を 10 本 → 250。落下帯と重ならない下段に置く
  for (let i = 0; i < 10; i++) {
    const x = (i % 2) * 3;
    const y = 5 + Math.floor(i / 2);
    game.seedBlocks([
      { x, y, block: num(5) },
      { x: x + 1, y, block: op("*") },
      { x: x + 2, y, block: num(5) },
    ]);
  }
  game.hardDrop();
  assertEquals(game.score >= 250, true);
  assertEquals(game.level, 4);
  // has rational base 250 plus diagonal sqrt2 bonuses
  assertEquals(game.scoreQuadratic.a, rational(250));
  assertEquals(game.scoreQuadratic.b.toNumber() > 0, true);
});

Deno.test("設計が負けを強制するとゲームオーバーになる", () => {
  const events: string[] = [];
  const game = new Game(8, 10, {
    design: designForScore(10, new Date("2026-12-30T12:00:00+09:00")),
    onEvent: (ev) => events.push(ev.type),
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(3) },
    { x: 1, y: 9, block: op("-") },
    { x: 2, y: 9, block: num(7) },
  ]);
  game.hardDrop();
  assert(game.isGameOver);
  assert(events.includes("gameover"));
});

Deno.test("設計がゼロ割を強制するとゲームオーバーになる", () => {
  const game = new Game(8, 10, {
    design: designForScore(1000, new Date("2026-12-30T12:00:00+09:00")),
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("/") },
    { x: 2, y: 9, block: num(0) },
  ]);
  game.hardDrop();
  assert(game.isGameOver);
});

Deno.test("コンストラクタで rng を渡せる", () => {
  const game = new Game(8, 10, { rng: () => 0.4 });
  assertEquals(game.current.pivot, num(4));
  assertEquals(game.next.pivot, num(4));
  assert(!game.isGameOver);
});

Deno.test("初期はレベル0の設計で数字1〜9と+が使われる", () => {
  const game = new Game(8, 10, { rng: () => 0.4 });
  assertEquals(game.level, 0);
  assertEquals(game.current.pivot, num(4));
  assertEquals(game.current.secondary, op("+"));
});

Deno.test("水平向きのハードドロップ後、片方は下まで落ちる", () => {
  // 左列だけ床があり、右列は空 → 横向きで着地すると右が浮くので重力で落とす
  // orientation 3 は secondary が右。spawn 付近では上向き回転が場外になるため、
  // 向きと位置は GameOptions で初期化する（公開 setter は持たない）。
  const current = new FallingPair(num(1), num(2));
  current.rotateCW();
  current.rotateCW();
  current.rotateCW();
  const game = new Game(4, 4, {
    current,
    next: new FallingPair(num(3), num(4)),
    position: { x: 1, y: 0 },
  });
  assertEquals(game.current.orientation, 3);
  assertEquals(game.position.x, 1);
  // 左下に障害（pivot側の列を埋める）
  game.seedBlocks([{ x: 1, y: 3, block: num(9) }]);
  game.hardDrop();
  // pivot(1) は y=2 に載り、secondary(2) は空列なので y=3 まで落ちる
  assertEquals(game.getCell(1, 2)?.kind, "num");
  assertEquals(game.getCell(1, 2)?.value, 1);
  assertEquals(game.getCell(2, 3)?.kind, "num");
  assertEquals(game.getCell(2, 3)?.value, 2);
  assertEquals(game.getCell(2, 2), null);
});

Deno.test("onEvent: moved rotated locked cleared levelup gameover", () => {
  const events: string[] = [];
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(5), num(6)),
    onEvent: (ev) => events.push(ev.type),
  });
  game.moveRight();
  assert(events.includes("moved"));
  game.rotateCW();
  assert(events.includes("rotated"));

  // 数式 + レベルアップ
  for (let i = 0; i < 10; i++) {
    const x = (i % 2) * 3;
    const y = 5 + Math.floor(i / 2);
    game.seedBlocks([
      { x, y, block: num(5) },
      { x: x + 1, y, block: op("*") },
      { x: x + 2, y, block: num(5) },
    ]);
  }
  game.hardDrop();
  assert(events.includes("locked"));
  assert(events.includes("cleared"));
  assert(events.includes("levelup"));
});

Deno.test("onEvent: cleared は消去セルと厳密なスコア差分をエフェクト向けに渡す", () => {
  const events: GameEvent[] = [];
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(9), num(9)),
    onEvent: (ev) => events.push(ev),
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("/") },
    { x: 2, y: 9, block: num(3) },
  ]);
  game.hardDrop();
  const clear = events.find((e) => e.type === "cleared");
  assert(clear && clear.type === "cleared");
  assertEquals(clear.scoreDelta, 1 / 3);
  assertEquals(clear.scoreRational, rational(1, 3));
  assertEquals(
    clear.cells.map((c) => [c.x, c.y]),
    [[0, 9], [1, 9], [2, 9]],
  );
  assertEquals(clear.cells.map((c) => c.block), [num(1), op("/"), num(3)]);
});

Deno.test("一つの演算子を中心に上下左右が同時に消えるとき、演算子は1回だけ消えスコアは合計になる", () => {
  const clearedEvents: Extract<GameEvent, { type: "cleared" }>[] = [];
  const game = new Game(8, 10, {
    current: pair(op("+"), num(1)),
    next: pair(num(7), num(8)),
    position: { x: 2, y: 1 },
    onEvent: (ev) => {
      if (ev.type === "cleared") clearedEvents.push(ev);
    },
  });
  // 横 2+3=5 と縦 1+5=6 が演算子 + (2,8) を共有する盤面
  game.seedBlocks([
    { x: 1, y: 9, block: num(2) },
    { x: 1, y: 8, block: num(2) },
    { x: 2, y: 9, block: num(5) },
    { x: 3, y: 9, block: num(4) },
    { x: 3, y: 8, block: num(3) },
  ]);
  game.rotateCW();
  game.rotateCW();
  game.hardDrop();

  assertEquals(clearedEvents.length, 1);
  const clear = clearedEvents[0];
  assertEquals(clear.scoreDelta, 11);
  assertEquals(clear.scoreRational, rational(11));
  assertEquals(game.scoreRational, rational(11));

  const coords = clear.cells.map((c) => [c.x, c.y]);
  assertEquals(coords.length, 5);
  for (const expected of [[1, 8], [2, 7], [2, 8], [2, 9], [3, 8]]) {
    assertEquals(
      coords.filter(([x, y]) => x === expected[0] && y === expected[1]).length,
      1,
    );
  }
  const sharedOps = clear.cells.filter((c) => c.x === 2 && c.y === 8);
  assertEquals(sharedOps.length, 1);
  assertEquals(sharedOps[0].block, op("+"));

  // 数式に使われなかった接地ブロックだけが最下段に残る
  assertEquals(game.getGrid().flat().filter((c) => c !== null).length, 2);
  assertEquals(game.getCell(1, 9), num(2));
  assertEquals(game.getCell(3, 9), num(4));
  for (let x = 0; x < 8; x++) {
    let seenEmpty = false;
    for (let y = 9; y >= 0; y--) {
      if (game.getCell(x, y) === null) seenEmpty = true;
      else assertEquals(seenEmpty, false, `floating block at (${x}, ${y})`);
    }
  }
});

Deno.test("空中の数式は消えず、接地したあとだけ消去され残りは重力で詰まる", () => {
  const clearedEvents: Extract<GameEvent, { type: "cleared" }>[] = [];
  const game = new Game(8, 10, {
    current: pair(op("+"), num(9)),
    next: pair(num(8), num(8)),
    position: { x: 1, y: 5 },
    onEvent: (ev) => {
      if (ev.type === "cleared") clearedEvents.push(ev);
    },
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 2, y: 9, block: num(3) },
    { x: 4, y: 9, block: num(7) },
  ]);
  game.rotateCW();
  game.rotateCW();
  game.rotateCW(); // 横並び: (1,5)=+, (2,5)=9

  assertEquals(clearedEvents.length, 0);
  game.tick();
  assertEquals(clearedEvents.length, 0);

  game.hardDrop();
  assertEquals(clearedEvents.length, 1);
  const clear = clearedEvents[0];
  assertEquals(clear.scoreRational, rational(4));
  assertEquals(
    clear.cells.map((c) => [c.x, c.y]),
    [[0, 9], [1, 9], [2, 9]],
  );
  // 消去されたセルはすべて地面に接地していた
  for (const c of clear.cells) {
    assertEquals(c.y, 9);
  }
  // 消去後は重力で詰まり、浮いたブロックや消えたセルの残骸はない
  assertEquals(game.getGrid().flat().filter((c) => c !== null).length, 2);
  assertEquals(game.getCell(2, 9), num(9));
  assertEquals(game.getCell(4, 9), num(7));
  for (let x = 0; x < 8; x++) {
    let seenEmpty = false;
    for (let y = 9; y >= 0; y--) {
      if (game.getCell(x, y) === null) seenEmpty = true;
      else assertEquals(seenEmpty, false, `floating block at (${x}, ${y})`);
    }
  }
});

Deno.test("onEvent: constructor gameover", () => {
  const events: string[] = [];
  const game = new Game(8, 1, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
    onEvent: (ev) => events.push(ev.type),
  });
  assert(game.isGameOver);
  assert(events.includes("gameover"));
});

Deno.test("onEvent: spawnNext gameover after fill", () => {
  const events: string[] = [];
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
    onEvent: (ev) => events.push(ev.type),
  });
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 8; x++) {
      game.seedBlocks([{ x, y, block: num(1) }]);
    }
  }
  game.hardDrop();
  assert(game.isGameOver);
  assert(events.includes("gameover"));
});

Deno.test("GameOptions current/next are cloned (external rotateCW cannot alias-mutate)", () => {
  const current = new FallingPair(num(1), num(2));
  const next = new FallingPair(num(3), num(4));
  const game = new Game(8, 10, { current, next });
  assertEquals(game.current.orientation, 0);
  current.rotateCW();
  next.rotateCW();
  next.rotateCW();
  assertEquals(current.orientation, 1);
  assertEquals(next.orientation, 2);
  assertEquals(game.current.orientation, 0);
  assertEquals(game.next.orientation, 0);
  // Pre-rotated option still copies orientation into the session clone
  const spun = new FallingPair(num(5), num(6));
  spun.rotateCW();
  spun.rotateCW();
  spun.rotateCW();
  const g2 = new Game(4, 4, {
    current: spun,
    next: new FallingPair(num(7), num(8)),
    position: { x: 1, y: 0 },
  });
  assertEquals(g2.current.orientation, 3);
  spun.rotateCW();
  assertEquals(spun.orientation, 0);
  assertEquals(g2.current.orientation, 3);
});

Deno.test("seedBlocks / getCell / isDeadCell encapsulate board", () => {
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(9), num(9)),
  });
  game.seedBlocks([
    { x: 3, y: 9, block: op("+") },
    { x: 4, y: 9, block: op("-") },
  ]);
  assertEquals(game.getCell(3, 9)?.kind, "op");
  assertEquals(game.isDeadCell(3, 9), true);
  assertEquals(game.isDeadCell(4, 9), true);
  assertEquals(game.getGrid()[9][3]?.kind, "op");
});

Deno.test("rotateCW blocked does not emit rotated", () => {
  const events: string[] = [];
  const game = new Game(8, 10, {
    current: pair(num(1), num(2)),
    next: pair(num(3), num(4)),
    onEvent: (ev) => events.push(ev.type),
  });
  for (let i = 0; i < 20; i++) game.moveLeft();
  events.length = 0;
  game.rotateCW();
  assertEquals(events.includes("rotated"), false);
});

Deno.test("ルール改定はゲーム開始時の now で固定されプレイ中に切り替わらない", () => {
  // Baseline: level 0 gives 1+2=3. We confirm a session started "now" uses
  // the rule that was effective at start time.
  const before = new Game(8, 10, {
    now: new Date("2026-05-31T12:00:00+09:00"),
    rng: () => 0.4,
  });
  assertEquals(before.level, 0);
  before.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("+") },
    { x: 2, y: 9, block: num(2) },
  ]);
  before.hardDrop();
  assertEquals(before.score, 3);
  // level is based on score (3 -> level 1 threshold is 0 but level 2 starts at 10)
  assertEquals(before.level, 1);
});

Deno.test("斜めの数式が消え、スコアはQ(sqrt(2))で保持される", () => {
  const events: GameEvent[] = [];
  const game = new Game(8, 10, {
    current: pair(num(9), num(9)),
    next: pair(num(9), num(9)),
    onEvent: (ev) => events.push(ev),
  });
  // Staircase after gravity: column heights 3,2,1 keep (0,7),(1,8),(2,9) diagonal.
  game.seedBlocks([
    { x: 0, y: 7, block: num(1) },
    { x: 0, y: 8, block: num(9) },
    { x: 0, y: 9, block: num(9) },
    { x: 1, y: 8, block: op("+") },
    { x: 1, y: 9, block: num(9) },
    { x: 2, y: 9, block: num(3) },
  ]);
  game.hardDrop();
  const clear = events.find((e) => e.type === "cleared");
  assert(clear && clear.type === "cleared");
  assertEquals(clear.scoreQuadratic, Quadratic.of(rational(0), rational(4)));
  assertEquals(clear.scoreDelta, 4 * Math.SQRT2);
  assertEquals(game.scoreQuadratic, Quadratic.of(rational(0), rational(4)));
  assertEquals(game.scoreRational, rational(0));
  assertEquals(game.score, 4 * Math.SQRT2);
  assertEquals(game.getCell(1, 8), null);
});
