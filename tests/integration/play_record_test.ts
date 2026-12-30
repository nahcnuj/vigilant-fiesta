/** Integration: Game events -> play log -> consistency validation. */
import { assert, assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Game } from "../../src/game.ts";
import { FallingPair, num, op } from "../../src/piece.ts";
import {
  PlayRecordBuilder,
  encodePlayLog,
  validatePlayLog,
} from "../../src/play-record.ts";

const PLAYER_ID = "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e";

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
  const log = encodePlayLog(record);
  const result = validatePlayLog(log, {
    score: game.score + 100000,
    playerId: PLAYER_ID,
    level: game.level,
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("checksum_mismatch"));
});
