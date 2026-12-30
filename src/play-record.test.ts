import { assert, assertEquals, assertMatch } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { sendGameOverEvent } from "./analytics.ts";
import {
  PLAY_RECORD_VERSION,
  PlayRecordBuilder,
  checksumPlayRecord,
  decodePlayLog,
  encodePlayLog,
  expectedLevelForScore,
  generateUuidV7,
  getOrCreatePlayerId,
  validateGameOverEvent,
  validatePlayLog,
  validatePlayRecord,
} from "./play-record.ts";

const SAMPLE_PLAYER_ID = generateUuidV7();

function sampleRecord(overrides: Partial<Parameters<typeof encodePlayLog>[0]> = {}) {
  return {
    version: 1,
    playerId: SAMPLE_PLAYER_ID,
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
    ...overrides,
  };
}

Deno.test("generateUuidV7 returns version 7 UUID", () => {
  const id = generateUuidV7(Date.UTC(2026, 11, 30, 0, 0, 0), () => 0.5);
  assertMatch(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

Deno.test("generateUuidV7 encodes timestamp in first 48 bits", () => {
  const now = Date.UTC(2026, 11, 30, 12, 34, 56);
  const id = generateUuidV7(now, () => 0.1);
  const hex = id.replace(/-/g, "").slice(0, 12);
  assertEquals(parseInt(hex, 16), now);
});

Deno.test("browser build targets browser platform so uuid does not pull node:crypto", async () => {
  // Without --platform browser, deno bundle resolves npm:uuid to its Node build,
  // leaving `import ... from "node:crypto"` in dist/main.js which browsers cannot load.
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../deno.json", import.meta.url)),
  ) as { tasks?: Record<string, string> };
  const buildTask = config.tasks?.build ?? "";
  assertMatch(buildTask, /deno bundle .*--platform browser\b/);
});

Deno.test("getOrCreatePlayerId reuses stored id", () => {
  const store = new Map<string, string>([["ochimono:player-id", "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e"]]);
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const id = getOrCreatePlayerId(storage, 0, () => 0);
  assertEquals(id, "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e");
});

Deno.test("getOrCreatePlayerId creates and stores id when missing", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const id = getOrCreatePlayerId(storage, Date.UTC(2026, 0, 1), () => 0.2);
  assertMatch(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assertEquals(store.get("ochimono:player-id"), id);
});

Deno.test("PlayRecordBuilder snapshot reflects clears and ticks", () => {
  const b = new PlayRecordBuilder();
  b.recordTick();
  b.recordTick();
  b.recordClear(10);
  b.recordClear(-4);
  const rec = b.snapshot({ playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e", score: 6, level: 1 });
  assertEquals(rec.version, PLAY_RECORD_VERSION);
  assertEquals(rec.score, 6);
  assertEquals(rec.level, 1);
  assertEquals(rec.clearCount, 2);
  assertEquals(rec.clearSum, 6);
  assertEquals(rec.maxClear, 10);
  assertEquals(rec.ticks, 2);
});

Deno.test("encode/decode play log round trip", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
  };
  const log = encodePlayLog(rec);
  const decoded = decodePlayLog(log);
  assert(decoded);
  assertEquals(decoded.version, 1);
  assertEquals(decoded.level, 2);
  assertEquals(decoded.clearCount, 3);
  assertEquals(decoded.clearSum, 42);
  assertEquals(decoded.maxClear, 20);
  assertEquals(decoded.ticks, 123);
  assertEquals(decoded.checksum, checksumPlayRecord(rec));
});

Deno.test("validatePlayRecord accepts consistent record", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 25,
    level: 2,
    clearCount: 2,
    clearSum: 25,
    maxClear: 20,
    ticks: 50,
  };
  const result = validatePlayRecord(rec);
  assertEquals(result.valid, true);
  assertEquals(result.reasons, []);
});

Deno.test("validatePlayRecord rejects score/sum mismatch", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 999,
    level: 2,
    clearCount: 2,
    clearSum: 25,
    maxClear: 20,
    ticks: 50,
  };
  const result = validatePlayRecord(rec);
  assertEquals(result.valid, false);
  assert(result.reasons.includes("score_sum_mismatch"));
});

Deno.test("validatePlayLog rejects tampered checksum/score", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
  };
  const log = encodePlayLog(rec);
  const tampered = log.replace("|s42|", "|s999|");
  const result = validatePlayLog(tampered, {
    score: 999,
    playerId: rec.playerId,
    level: rec.level,
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("checksum_mismatch"));
});

Deno.test("validatePlayLog accepts matching score and log", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
  };
  const log = encodePlayLog(rec);
  const result = validatePlayLog(log, {
    score: 42,
    playerId: rec.playerId,
    level: 2,
  });
  assertEquals(result.valid, true);
});

Deno.test("expectedLevelForScore matches known thresholds", () => {
  assertEquals(expectedLevelForScore(0), 0);
  assertEquals(expectedLevelForScore(9), 1);
  assertEquals(expectedLevelForScore(10), 2);
  assertEquals(expectedLevelForScore(50), 3);
  assertEquals(expectedLevelForScore(250), 4);
  assertEquals(expectedLevelForScore(1000), 5);
  assertEquals(expectedLevelForScore(5000), 6);
});

Deno.test("PlayRecordBuilder handles decimal score deltas from division", () => {
  const b = new PlayRecordBuilder();
  b.recordClear(2.5);
  b.recordClear(-0.3);
  const rec = b.snapshot({ playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e", score: 2.2, level: 1 });
  assertEquals(rec.clearSum, 2.2);
  assertEquals(rec.maxClear, 2.5);
  assertEquals(validatePlayRecord(rec).valid, true);
});

Deno.test("encoded play log stays within GA4 event parameter limit", () => {
  const rec = {
    version: 1,
    playerId: "018f3b6e-8f2a-7b2c-9d3e-4f5a6b7c8d9e",
    score: 1234567.8,
    level: 99,
    clearCount: 99999,
    clearSum: 1234567.8,
    maxClear: 98765.4,
    ticks: 9999999,
  };
  const log = encodePlayLog(rec);
  assert(log.length <= 100, `play log too long: ${log.length}`);
  assertEquals(validatePlayLog(log, { score: rec.score, playerId: rec.playerId, level: rec.level }).valid, true);
});

Deno.test("decodePlayLog rejects logs exceeding GA4 100-char parameter limit", () => {
  const rec = sampleRecord();
  const log = `${encodePlayLog(rec)}|pad${"0".repeat(100)}`;
  assert(log.length > 100);
  assertEquals(decodePlayLog(log), null);
  assertEquals(
    validatePlayLog(log, { score: rec.score, playerId: rec.playerId, level: rec.level })
      .reasons,
    ["invalid_play_log"],
  );
});

Deno.test("validatePlayLog rejects unknown player id via checksum", () => {
  const rec = sampleRecord();
  const log = encodePlayLog(rec);
  const result = validatePlayLog(log, {
    score: 42,
    playerId: "01900000-0000-7000-8000-000000000000",
    level: 2,
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("checksum_mismatch"));
});

Deno.test("validatePlayRecord accepts a legitimate negative score", () => {
  const rec = sampleRecord({
    score: -4,
    level: 0,
    clearCount: 1,
    clearSum: -4,
    maxClear: -4,
    ticks: 10,
  });
  assertEquals(validatePlayRecord(rec).valid, true);
});

Deno.test("validateGameOverEvent accepts GA4 string parameters", () => {
  const rec = sampleRecord();
  const log = encodePlayLog(rec);
  const result = validateGameOverEvent({
    score: "42",
    player_id: rec.playerId,
    play_log: log,
    level: "2",
  });
  assertEquals(result.valid, true);
  assertEquals(result.reasons, []);
});

Deno.test("validateGameOverEvent accepts numeric parameters without level", () => {
  const rec = sampleRecord();
  const result = validateGameOverEvent({
    score: rec.score,
    player_id: rec.playerId,
    play_log: encodePlayLog(rec),
  });
  assertEquals(result.valid, true);
});

Deno.test("validateGameOverEvent rejects inflated score from GA4 dimensions", () => {
  const rec = sampleRecord();
  const result = validateGameOverEvent({
    score: "999999",
    player_id: rec.playerId,
    play_log: encodePlayLog(rec),
    level: "2",
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("checksum_mismatch"));
  assert(result.reasons.includes("score_sum_mismatch"));
});

Deno.test("validateGameOverEvent rejects missing or malformed fields", () => {
  const rec = sampleRecord();
  const log = encodePlayLog(rec);
  assertEquals(validateGameOverEvent(null).reasons, ["missing_event_params"]);
  assertEquals(
    validateGameOverEvent({ score: "abc", player_id: rec.playerId, play_log: log })
      .reasons,
    ["invalid_score"],
  );
  assertEquals(
    validateGameOverEvent({ score: "42", play_log: log }).valid,
    false,
  );
  assertEquals(
    validateGameOverEvent({ score: "42", player_id: rec.playerId })
      .reasons,
    ["invalid_play_log"],
  );
  assertEquals(
    validateGameOverEvent({
      score: "42",
      player_id: rec.playerId,
      play_log: log,
      level: "two",
    }).reasons,
    ["invalid_level"],
  );
});

function withGameOverGtag(fn: () => void): unknown[][] {
  const g = globalThis as unknown as { location?: unknown; gtag?: unknown };
  const prevLoc = g.location;
  const prevGtag = g.gtag;
  const calls: unknown[][] = [];
  Object.defineProperty(globalThis, "location", {
    value: { search: "" },
    configurable: true,
    writable: true,
  });
  (globalThis as unknown as { gtag: (...a: unknown[]) => void }).gtag = (
    ...args: unknown[]
  ) => {
    calls.push(args);
  };
  try {
    fn();
  } finally {
    Object.defineProperty(globalThis, "location", {
      value: prevLoc,
      configurable: true,
      writable: true,
    });
    (globalThis as unknown as { gtag?: unknown }).gtag = prevGtag;
  }
  return calls;
}

/** Deterministic PRNG (mulberry32) so generated fuzz cases are reproducible. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Generate a legitimate play record from random clear/tick sequences. */
function generateLegitimateRecord(rng: () => number): ReturnType<PlayRecordBuilder["snapshot"]> {
  const builder = new PlayRecordBuilder();
  const clearCount = rng() < 0.1 ? 0 : 1 + Math.floor(rng() * 30);
  for (let i = 0; i < clearCount; i++) {
    // Tenth-precision score deltas in [-10000.0, +9999.9].
    builder.recordClear((Math.floor(rng() * 200000) - 100000) / 10);
  }
  const ticks = Math.floor(rng() * 300);
  for (let i = 0; i < ticks; i++) builder.recordTick();

  const nowMs = Date.UTC(2026, 0, 1) + Math.floor(rng() * 365 * 24 * 3600 * 1000);
  const playerId = generateUuidV7(nowMs, rng);
  const score = builder.snapshot({ playerId, score: 0, level: 0 }).clearSum;
  return builder.snapshot({
    playerId,
    score,
    level: expectedLevelForScore(score),
  });
}

/** Generate N reproducible but varied legitimate play records (fuzz cases). */
function* generateLegitimateCases(count: number, seed: number) {
  const rng = createRng(seed);
  for (let i = 0; i < count; i++) {
    yield generateLegitimateRecord(rng);
  }
}

Deno.test("any generated legitimate play log can be sent to GA4 and pass validation", () => {
  let generated = 0;
  for (const record of generateLegitimateCases(200, 0x130c4a7e)) {
    generated++;
    const validation = validatePlayRecord(record);
    assertEquals(validation.valid, true, validation.reasons.join(", "));
    const log = encodePlayLog(record);
    assert(log.length <= 100, `play log too long: ${log.length}`);
    assertEquals(
      checksumPlayRecord(record),
      decodePlayLog(log)?.checksum,
    );
    const calls = withGameOverGtag(() =>
      sendGameOverEvent({
        score: record.score,
        playerId: record.playerId,
        playLog: log,
      })
    );
    assertEquals(calls.length, 1);
    const params = calls[0][2] as Parameters<typeof validateGameOverEvent>[0];
    for (const value of Object.values(params ?? {})) {
      assertEquals(typeof value, "string");
    }
    const result = validateGameOverEvent(params);
    assertEquals(result.valid, true, result.reasons.join(", "));
  }
  assert(generated > 100, "expected fuzz cases to be generated");
});
