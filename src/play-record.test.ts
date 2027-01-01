import {
  assert,
  assertEquals,
  assertMatch,
  assertThrows,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { sendGameOverEvent } from "./analytics.ts";
import {
  PLAY_RECORD_VERSION,
  PlayRecordBuilder,
  addHighScore,
  checksumPlayRecord,
  decodePlayLog,
  encodePlayLog,
  displayPlayerName,
  expectedLevelForScore,
  formatHighScoreScore,
  formatStoredPlayerId,
  generateUuidV7,
  getOrCreatePlayerId,
  getOrCreatePlayerIdentity,
  loadHighScores,
  parseStoredPlayerId,
  saveHighScores,
  setStoredPlayerName,
  validateGameOverEvent,
  validatePlayLog,
  validatePlayRecord,
  type PlayRecord,
  type RawPlayRecord,
} from "./play-record.ts";

const SAMPLE_PLAYER_ID = generateUuidV7();
const SAMPLE_STARTED_AT_MS = Date.parse("2026-12-26T23:50:00+09:00");

function mustRecord(raw: RawPlayRecord): PlayRecord {
  const result = validatePlayRecord(raw);
  assert(result.valid, result.reasons.join(", "));
  assert(result.record);
  return result.record;
}

function sampleRecord(overrides: Partial<RawPlayRecord> = {}): PlayRecord {
  return mustRecord({
    version: PLAY_RECORD_VERSION,
    playerId: SAMPLE_PLAYER_ID,
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
    startedAtMs: SAMPLE_STARTED_AT_MS,
    ...overrides,
  });
}

Deno.test("generateUuidV7 returns version 7 UUID", () => {
  const id = generateUuidV7(Date.UTC(2026, 11, 30, 0, 0, 0));
  assertMatch(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

Deno.test("SAMPLE_PLAYER_ID is a real UUIDv7", () => {
  assertMatch(
    SAMPLE_PLAYER_ID,
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});

Deno.test("generateUuidV7 encodes timestamp in first 48 bits", () => {
  const now = Date.UTC(2026, 11, 30, 12, 34, 56);
  const id = generateUuidV7(now);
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
  const store = new Map<string, string>([["ochimono:player-id", SAMPLE_PLAYER_ID]]);
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const id = getOrCreatePlayerId(storage, 0);
  assertEquals(id, SAMPLE_PLAYER_ID);
  // Legacy UUID-only value remains UUID-only when name is anonymous/empty.
  assertEquals(store.get("ochimono:player-id"), SAMPLE_PLAYER_ID);
});

Deno.test("getOrCreatePlayerId creates and stores id when missing", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const id = getOrCreatePlayerId(storage, Date.UTC(2026, 0, 1));
  assertMatch(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // Anonymous (default empty name) is stored as legacy UUID-only format.
  assertEquals(store.get("ochimono:player-id"), id);
});

Deno.test("getOrCreatePlayerIdentity defaults to anonymous (empty) name and legacy UUID-only storage", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const identity = getOrCreatePlayerIdentity(storage, Date.UTC(2026, 0, 1));
  assertEquals(identity.name, "");
  assertEquals(store.get("ochimono:player-id"), identity.id);
  const loaded = getOrCreatePlayerIdentity(storage, 0);
  assertEquals(loaded, identity);
});

Deno.test("setStoredPlayerName keeps UUID and updates name", () => {
  const store = new Map<string, string>([["ochimono:player-id", `${SAMPLE_PLAYER_ID}\u0000Old`]]);
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const next = setStoredPlayerName("Alice", storage, 0);
  assertEquals(next, { id: SAMPLE_PLAYER_ID, name: "Alice" });
  assertEquals(store.get("ochimono:player-id"), `${SAMPLE_PLAYER_ID}\u0000Alice`);
});

Deno.test("parseStoredPlayerId accepts NUL-delimited and legacy UUID values", () => {
  assertEquals(parseStoredPlayerId(`${SAMPLE_PLAYER_ID}\u0000Alice`), { id: SAMPLE_PLAYER_ID, name: "Alice" });
  assertEquals(parseStoredPlayerId(SAMPLE_PLAYER_ID), { id: SAMPLE_PLAYER_ID, name: "" });
  assertEquals(parseStoredPlayerId("bad\u0000Alice"), null);
  assertEquals(formatStoredPlayerId(SAMPLE_PLAYER_ID, "Alice"), `${SAMPLE_PLAYER_ID}\u0000Alice`);
});

Deno.test("anonymous/empty name uses legacy UUID-only format (no NUL)", () => {
  assertEquals(formatStoredPlayerId(SAMPLE_PLAYER_ID, ""), SAMPLE_PLAYER_ID);
  assertEquals(formatStoredPlayerId(SAMPLE_PLAYER_ID, "   "), SAMPLE_PLAYER_ID);
  assertEquals(displayPlayerName(""), "匿名");
  assertEquals(displayPlayerName("Alice"), "Alice");
});

Deno.test("load/save/add high scores keep top 5 by score", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  saveHighScores([
    { name: "A", score: 10, at: 1 },
    { name: "B", score: 30, at: 2 },
    { name: "C", score: 20, at: 3 },
    { name: "D", score: 5, at: 4 },
    { name: "E", score: 40, at: 5 },
    { name: "F", score: 1, at: 6 },
  ], storage);
  assertEquals(loadHighScores(storage).map((e) => [e.name, e.score]), [["E", 40], ["B", 30], ["C", 20], ["A", 10], ["D", 5]]);

  const next = addHighScore({ name: "G", score: 25, at: 7 }, storage);
  assertEquals(next.map((e) => e.name), ["E", "B", "G", "C", "A"]);
});

Deno.test("PlayRecordBuilder snapshot reflects clears and ticks", () => {
  const b = new PlayRecordBuilder();
  b.recordTick();
  b.recordTick();
  b.recordClear(10);
  b.recordClear(-4);
  const rec = b.snapshot({ playerId: SAMPLE_PLAYER_ID, score: 6, level: 1 });
  assert(rec);
  assertEquals(rec.version, PLAY_RECORD_VERSION);
  assertEquals(rec.score, 6);
  assertEquals(rec.level, 1);
  assertEquals(rec.clearCount, 2);
  assertEquals(rec.clearSum, 6);
  assertEquals(rec.maxClear, 10);
  assertEquals(rec.ticks, 2);
});

Deno.test("PlayRecordBuilder snapshot rejects inconsistent state", () => {
  const b = new PlayRecordBuilder();
  b.recordClear(10);
  assertEquals(b.snapshot({ playerId: SAMPLE_PLAYER_ID, score: 99, level: 1 }), null);
  assertEquals(b.snapshot({ playerId: "not-a-uuid", score: 10, level: 1 }), null);
});

Deno.test("encode/decode play log round trip", () => {
  const rec = sampleRecord();
  const log = encodePlayLog(rec);
  const decoded = decodePlayLog(log);
  assert(decoded);
  assertEquals(decoded.version, PLAY_RECORD_VERSION);
  assertEquals(decoded.level, 2);
  assertEquals(decoded.clearCount, 3);
  assertEquals(decoded.clearSum, 42);
  assertEquals(decoded.maxClear, 20);
  assertEquals(decoded.ticks, 123);
  assertEquals(decoded.checksum, checksumPlayRecord(rec));
});

Deno.test("validatePlayRecord accepts consistent record", () => {
  const rec = sampleRecord({
    score: 25,
    level: 2,
    clearCount: 2,
    clearSum: 25,
    maxClear: 20,
    ticks: 50,
  });
  const result = validatePlayRecord(rec);
  assertEquals(result.valid, true);
  assertEquals(result.reasons, []);
  assertEquals(result.record, rec);
});

Deno.test("validatePlayRecord returns a frozen PlayRecord with only validated fields", () => {
  const raw = {
    ...sampleRecord(),
    // Extra untrusted property must not be carried into the validated record.
    injected: true,
  };
  const result = validatePlayRecord(raw);
  assert(result.valid);
  assert(result.record);
  assert(Object.isFrozen(result.record));
  assertEquals(Object.keys(result.record).sort(), [
    "clearCount",
    "clearSum",
    "level",
    "maxClear",
    "playerId",
    "score",
    "startedAtMs",
    "ticks",
    "version",
  ]);
});

Deno.test("encodePlayLog rejects unvalidated record objects", () => {
  const raw = {
    version: PLAY_RECORD_VERSION,
    playerId: SAMPLE_PLAYER_ID,
    score: 42,
    level: 2,
    clearCount: 3,
    clearSum: 42,
    maxClear: 20,
    ticks: 123,
  };
  assertThrows(
    () => encodePlayLog(raw as unknown as PlayRecord),
    TypeError,
  );
});

Deno.test("PlayRecord brand is non-enumerable and not copied by spread or assign", () => {
  const rec = sampleRecord();
  const copiedKeys = Reflect.ownKeys({ ...rec });
  assertEquals(copiedKeys.length, 9);
  const assigned = Object.assign({}, rec);
  assertEquals(Reflect.ownKeys(assigned).length, 9);
});

Deno.test("encodePlayLog rejects tampered or unfrozen clones carrying a copied brand", () => {
  const rec = sampleRecord();
  assertThrows(
    () => encodePlayLog({ ...rec, score: 999 }),
    TypeError,
  );
  const assignedTampered = Object.assign({}, rec, { clearSum: 999 });
  assertThrows(
    () => encodePlayLog(assignedTampered),
    TypeError,
  );
  const symbols = Object.getOwnPropertySymbols(rec);
  assertEquals(symbols.length, 1);
  const forged: Record<PropertyKey, unknown> = {
    version: rec.version,
    playerId: rec.playerId,
    score: 999,
    level: rec.level,
    clearCount: rec.clearCount,
    clearSum: 999,
    maxClear: rec.maxClear,
    ticks: rec.ticks,
    startedAtMs: rec.startedAtMs,
  };
  forged[symbols[0]] = true;
  assertThrows(
    () => encodePlayLog(forged as unknown as PlayRecord),
    TypeError,
  );
});

Deno.test("validatePlayRecord snapshots fields so changing getters cannot produce an invalid PlayRecord", () => {
  let scoreReads = 0;
  const hostile = {
    ...sampleRecord(),
    get score() {
      scoreReads += 1;
      // First two reads (checksum + validation) are consistent; later reads are forged.
      return scoreReads <= 2 ? 42 : 999999;
    },
  };
  const result = validatePlayRecord(hostile);
  assert(result.valid, result.reasons.join(", "));
  assertEquals(result.record.score, 42);
  assertEquals(validatePlayRecord(result.record).valid, true);
  assertEquals(
    validatePlayLog(encodePlayLog(result.record), {
      score: result.record.score,
      playerId: result.record.playerId,
      level: result.record.level,
    }).valid,
    true,
  );
});

Deno.test("encodePlayLog rejects forged frozen branded objects with extra properties or accessors", () => {
  const rec = sampleRecord();
  const brand = Object.getOwnPropertySymbols(rec)[0];
  const extra = Object.freeze({
    ...rec,
    injected: true,
    [brand]: true,
  });
  assertThrows(() => encodePlayLog(extra as unknown as PlayRecord), TypeError);

  let reads = 0;
  const accessor = Object.defineProperty(
    { ...rec, [brand]: true },
    "score",
    {
      get: () => (++reads === 1 ? 42 : 999999),
      enumerable: true,
      configurable: false,
    },
  );
  Object.freeze(accessor);
  assertThrows(() => encodePlayLog(accessor as unknown as PlayRecord), TypeError);
});

Deno.test("validatePlayRecord rejects maxClear inconsistent with a single clear", () => {
  const result = validatePlayRecord({
    version: PLAY_RECORD_VERSION,
    playerId: SAMPLE_PLAYER_ID,
    score: 42,
    level: 2,
    clearCount: 1,
    clearSum: 42,
    maxClear: 5,
    ticks: 10,
    startedAtMs: SAMPLE_STARTED_AT_MS,
  });
  assertEquals(result.valid, false);
  assertEquals(result.record, undefined);
  assert(result.reasons.includes("max_clear_mismatch"), result.reasons.join(", "));
});

Deno.test("validatePlayRecord rejects maxClear too small for the clear sum", () => {
  const result = validatePlayRecord({
    version: PLAY_RECORD_VERSION,
    playerId: SAMPLE_PLAYER_ID,
    score: 100,
    level: 2,
    clearCount: 2,
    clearSum: 100,
    maxClear: 30,
    ticks: 10,
    startedAtMs: SAMPLE_STARTED_AT_MS,
  });
  assertEquals(result.valid, false);
  assertEquals(result.record, undefined);
  assert(result.reasons.includes("max_clear_too_small"), result.reasons.join(", "));
});

Deno.test("validatePlayRecord rejects score/sum mismatch", () => {
  const rec = {
    version: PLAY_RECORD_VERSION,
    playerId: SAMPLE_PLAYER_ID,
    score: 999,
    level: 2,
    clearCount: 2,
    clearSum: 25,
    maxClear: 20,
    ticks: 50,
    startedAtMs: SAMPLE_STARTED_AT_MS,
  };
  const result = validatePlayRecord(rec);
  assertEquals(result.valid, false);
  assertEquals(result.record, undefined);
  assert(result.reasons.includes("score_sum_mismatch"));
});

Deno.test("validatePlayLog rejects tampered checksum/score", () => {
  const rec = sampleRecord();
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
  const rec = sampleRecord();
  const log = encodePlayLog(rec);
  const result = validatePlayLog(log, {
    score: 42,
    playerId: rec.playerId,
    level: 2,
  });
  assertEquals(result.valid, true);
  assertEquals(result.record, rec);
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
  const rec = b.snapshot({ playerId: SAMPLE_PLAYER_ID, score: 2.2, level: 1 });
  assert(rec);
  assertEquals(rec.clearSum, 2.2);
  assertEquals(rec.maxClear, 2.5);
  assertEquals(validatePlayRecord(rec).valid, true);
});

Deno.test("encoded play log stays within GA4 event parameter limit", () => {
  const rec = sampleRecord({
    score: 1234567.8,
    level: 99,
    clearCount: 99999,
    clearSum: 1234567.8,
    maxClear: 98765.4,
    ticks: 9999999,
  });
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
  assertEquals(result.record, rec);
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

/** Generate a legitimate play record from random clear/tick sequences (fuzz). */
function generateLegitimateRecord(): PlayRecord {
  const builder = new PlayRecordBuilder();
  const clearCount = Math.random() < 0.1 ? 0 : 1 + Math.floor(Math.random() * 30);
  let score = 0;
  for (let i = 0; i < clearCount; i++) {
    // Tenth-precision score deltas in [-10000.0, +9999.9].
    const delta = (Math.floor(Math.random() * 200000) - 100000) / 10;
    builder.recordClear(delta);
    score = Math.round((score + delta) * 10) / 10;
  }
  const ticks = Math.floor(Math.random() * 300);
  for (let i = 0; i < ticks; i++) builder.recordTick();

  const nowMs = Date.UTC(2026, 0, 1) + Math.floor(Math.random() * 365 * 24 * 3600 * 1000);
  const playerId = generateUuidV7(nowMs);
  const record = builder.snapshot({
    playerId,
    score,
    level: expectedLevelForScore(score),
  });
  assert(record);
  return record;
}

Deno.test("any generated legitimate play log can be sent to GA4 and pass validation", () => {
  for (let i = 0; i < 200; i++) {
    const record = generateLegitimateRecord();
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
});

Deno.test("PlayRecordBuilder embeds play start time in the play log", () => {
  const startedAtMs = Date.parse("2026-12-26T23:50:00+09:00");
  const b = new PlayRecordBuilder(startedAtMs);
  b.recordClear(10);
  b.recordTick();
  const rec = b.snapshot({
    playerId: SAMPLE_PLAYER_ID,
    score: 10,
    level: expectedLevelForScore(10),
  });
  assert(rec);
  assertEquals(rec.version, PLAY_RECORD_VERSION);
  assertEquals(rec.startedAtMs, startedAtMs);
  const log = encodePlayLog(rec);
  assert(log.length <= 100, `play log too long: ${log.length}`);
  assertEquals(decodePlayLog(log)?.startedAtMs, startedAtMs);
  const result = validateGameOverEvent({
    score: String(rec.score),
    player_id: rec.playerId,
    play_log: log,
  });
  assertEquals(result.valid, true, result.reasons.join(", "));
  assertEquals(result.record?.startedAtMs, startedAtMs);
});

Deno.test("play logs missing startedAtMs are rejected", () => {
  const rec = sampleRecord();
  const log = encodePlayLog(rec).replace(/\|d\d+/, "");
  assertEquals(decodePlayLog(log), null);
  const result = validateGameOverEvent({
    score: String(rec.score),
    player_id: rec.playerId,
    play_log: log,
  });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("invalid_play_log"));
});

Deno.test("validatePlayRecord rejects unsupported versions", () => {
  const result = validatePlayRecord({ ...sampleRecord(), version: 2 });
  assertEquals(result.valid, false);
  assert(result.reasons.includes("unsupported_version"));
});

Deno.test("play log rejects tampered or invalid startedAtMs", () => {
  const startedAtMs = Date.parse("2026-12-26T23:50:00+09:00");
  const rec = sampleRecord({ startedAtMs });
  const log = encodePlayLog(rec);
  const tampered = log.replace(String(startedAtMs), String(startedAtMs + 1000));
  assertEquals(
    validatePlayLog(tampered, {
      score: rec.score,
      playerId: rec.playerId,
      level: rec.level,
    }).reasons.includes("checksum_mismatch"),
    true,
  );
  assertEquals(
    validatePlayRecord({ ...sampleRecord(), startedAtMs: -1 }).reasons
      .includes("invalid_start_time"),
    true,
  );
  assertEquals(
    validatePlayRecord({ ...sampleRecord(), startedAtMs: 1.5 }).reasons
      .includes("invalid_start_time"),
    true,
  );
  assertEquals(
    validatePlayRecord({ ...sampleRecord(), startedAtMs: Date.UTC(2100, 0, 2) })
      .reasons.includes("invalid_start_time"),
    true,
  );
  assertEquals(
    validatePlayRecord(
      { ...sampleRecord(), startedAtMs: undefined } as unknown as RawPlayRecord,
    ).reasons.includes("invalid_start_time"),
    true,
  );
});

Deno.test("PlayRecordBuilder snapshot accepts sqrt(2) diagonal scores without changing 1e-9 threshold", () => {
  const b = new PlayRecordBuilder();
  b.recordClear(4 * Math.SQRT2);
  const rawScore = 4 * Math.SQRT2;
  const rec = b.snapshot({ playerId: SAMPLE_PLAYER_ID, score: rawScore, level: expectedLevelForScore(rawScore) });
  assert(rec, "diagonal sqrt(2) score must produce a valid play record");
  assertEquals(rec.score, rec.clearSum);

  const log = encodePlayLog(rec);
  const validated = validatePlayLog(log, {
    score: rec.score,
    playerId: rec.playerId,
    level: rec.level,
  });
  assertEquals(validated.valid, true, validated.reasons.join(", "));

  // Comparison threshold must remain 1e-9 (閾値変えない): a 1e-6 offset must fail.
  const offByMicro = validatePlayLog(log, {
    score: rec.score + 1e-6,
    playerId: rec.playerId,
    level: rec.level,
  });
  assertEquals(offByMicro.valid, false);
  assert(offByMicro.reasons.includes("score_sum_mismatch"));
});

Deno.test("high scores preserve sqrt(2) score precision across add/load/save round trips", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  const diagScore = 4 * Math.SQRT2;
  const roundedDiag = Math.round(diagScore * 1e6) / 1e6;
  const next = addHighScore({ name: "D", score: diagScore, at: 1 }, storage);
  assertEquals(next[0].score, roundedDiag);
  assertEquals(loadHighScores(storage)[0].score, roundedDiag);

  saveHighScores(next, storage);
  assertEquals(loadHighScores(storage)[0].score, roundedDiag);
});

Deno.test("formatHighScoreScore formats integers, tenth fractions and sqrt(2) approximations", () => {
  assertEquals(formatHighScoreScore(10), "10");
  assertEquals(formatHighScoreScore(0.5), "1/2");
  assertEquals(formatHighScoreScore(4 * Math.SQRT2), (4 * Math.SQRT2).toFixed(2));
  assertEquals(formatHighScoreScore(Math.round(4 * Math.SQRT2 * 1e6) / 1e6), (4 * Math.SQRT2).toFixed(2));
});
