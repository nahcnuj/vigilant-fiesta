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
      playerName: "@pronahcnuj",
    });
    assert(eventParams);
    for (const value of Object.values(eventParams)) {
      assertEquals(typeof value, "string");
    }
    assertEquals(eventParams.player_name, "@pronahcnuj");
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
