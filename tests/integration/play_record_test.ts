/** Integration: Game events -> play log -> consistency validation. */
import { assert, assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Game } from "../../src/game.ts";
import { FallingPair, num, op } from "../../src/piece.ts";
import { sendGameOverEvent } from "../../src/analytics.ts";
import {
  PlayRecordBuilder,
  encodePlayLog,
  generateUuidV7,
  validateGameOverEvent,
  validatePlayLog,
} from "../../src/play-record.ts";

const PLAYER_ID = generateUuidV7();

Deno.test("integration: real play events produce a consistent play log", () => {
  const builder = new PlayRecordBuilder();
  const game = new Game(8, 10, {
    current: new FallingPair(num(9), num(9)),
    next: new FallingPair(num(1), num(1)),
    onEvent: (ev) => {
      if (ev.type === "cleared") builder.recordClear(ev.scoreDelta);
    },
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("+") },
    { x: 2, y: 9, block: num(3) },
  ]);
  game.hardDrop();
  assert(game.score > 0);

  const record = builder.snapshot({
    playerId: PLAYER_ID,
    score: game.score,
    level: game.level,
  });
  assert(record);
  const log = encodePlayLog(record);
  const result = validatePlayLog(log, {
    score: game.score,
    playerId: PLAYER_ID,
    level: game.level,
  });
  assertEquals(result.valid, true, result.reasons.join(", "));
});

Deno.test("integration: inflated score is rejected", () => {
  const builder = new PlayRecordBuilder();
  const game = new Game(8, 10, {
    current: new FallingPair(num(9), num(9)),
    next: new FallingPair(num(1), num(1)),
    onEvent: (ev) => {
      if (ev.type === "cleared") builder.recordClear(ev.scoreDelta);
    },
  });
  game.seedBlocks([
    { x: 0, y: 9, block: num(1) },
    { x: 1, y: 9, block: op("+") },
    { x: 2, y: 9, block: num(3) },
  ]);
  game.hardDrop();

  const record = builder.snapshot({
    playerId: PLAYER_ID,
    score: game.score,
    level: game.level,
  });
  assert(record);
  const log = encodePlayLog(record);
  const result = validatePlayLog(log, {
    score: game.score + 100000,
    playerId: PLAYER_ID,
    level: game.level,
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("checksum_mismatch"));
});

Deno.test("integration: GA4 game_over dimensions pass validation for real play", () => {
  const g = globalThis as unknown as { location?: unknown; gtag?: unknown };
  const prevLoc = g.location;
  const prevGtag = g.gtag;
  let eventParams: Record<string, unknown> | undefined;
  Object.defineProperty(globalThis, "location", {
    value: { search: "" },
    configurable: true,
    writable: true,
  });
  g.gtag = (_name: string, event: string, params?: Record<string, unknown>) => {
    if (event === "game_over") eventParams = params;
  };

  try {
    const builder = new PlayRecordBuilder();
    const game = new Game(8, 10, {
      current: new FallingPair(num(9), num(9)),
      next: new FallingPair(num(1), num(1)),
      onEvent: (ev) => {
        if (ev.type === "cleared") builder.recordClear(ev.scoreDelta);
        if (ev.type === "locked") builder.recordTick();
      },
    });
    game.seedBlocks([
      { x: 0, y: 9, block: num(1) },
      { x: 1, y: 9, block: op("+") },
      { x: 2, y: 9, block: num(3) },
    ]);
    game.hardDrop();
    assert(game.score > 0);

    const record = builder.snapshot({
      playerId: PLAYER_ID,
      score: game.score,
      level: game.level,
    });
    assert(record);
    sendGameOverEvent({
      score: record.score,
      playerId: record.playerId,
      playLog: encodePlayLog(record),
    });
    assert(eventParams);
    for (const value of Object.values(eventParams)) {
      assertEquals(typeof value, "string");
    }
    assertEquals(
      validateGameOverEvent(eventParams as {
        score?: string;
        player_id?: string;
        play_log?: string;
      }).valid,
      true,
    );
  } finally {
    Object.defineProperty(globalThis, "location", {
      value: prevLoc,
      configurable: true,
      writable: true,
    });
    g.gtag = prevGtag;
  }
});

Deno.test("integration: diagonal sqrt(2) clear score produces a valid play record and game_over event", () => {
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, "location");
  const g = globalThis as unknown as { gtag?: unknown };
  const prevGtag = g.gtag;
  let eventParams: Record<string, unknown> | null = null;
  Object.defineProperty(globalThis, "location", {
    value: { href: "https://example.com/" },
    configurable: true,
    writable: true,
  });
  g.gtag = (...args: unknown[]) => {
    if (args[0] === "event" && args[1] === "game_over") {
      eventParams = args[2] as Record<string, unknown>;
    }
  };

  try {
    const builder = new PlayRecordBuilder();
    const game = new Game(8, 10, {
      current: new FallingPair(num(9), num(9)),
      next: new FallingPair(num(9), num(9)),
      onEvent: (ev) => {
        if (ev.type === "cleared") builder.recordClear(ev.scoreDelta);
      },
    });
    game.seedBlocks([
      { x: 0, y: 7, block: num(1) },
      { x: 0, y: 8, block: num(9) },
      { x: 0, y: 9, block: num(9) },
      { x: 1, y: 8, block: op("+") },
      { x: 1, y: 9, block: num(9) },
      { x: 2, y: 9, block: num(3) },
    ]);
    game.hardDrop();

    // Diagonal 1+3=4 contributes 4*sqrt(2); exact Q(sqrt(2)) part stays irrational.
    assertEquals(game.scoreQuadratic.b.toNumber(), 4);
    assert(Math.abs(game.score - 4 * Math.SQRT2) < 1e-12);

    const record = builder.snapshot({
      playerId: PLAYER_ID,
      score: game.score,
      level: game.level,
    });
    assert(record, "snapshot must not drop diagonal sqrt(2) scores");

    const log = encodePlayLog(record);
    const direct = validatePlayLog(log, {
      score: record.score,
      playerId: record.playerId,
      level: record.level,
    });
    assertEquals(direct.valid, true, direct.reasons.join(", "));

    sendGameOverEvent({
      score: record.score,
      playerId: record.playerId,
      playLog: log,
    });
    assert(eventParams);
    const ga4Result = validateGameOverEvent(eventParams as {
      score?: string;
      player_id?: string;
      play_log?: string;
    });
    assertEquals(ga4Result.valid, true, ga4Result.reasons.join(", "));
  } finally {
    if (prevLoc) Object.defineProperty(globalThis, "location", prevLoc);
    else delete (globalThis as Record<string, unknown>).location;
    g.gtag = prevGtag;
  }
});
