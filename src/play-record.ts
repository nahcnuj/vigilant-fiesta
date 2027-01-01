/**
 * Play record for GA4 custom dimensions and anti-cheat consistency checks.
 *
 * The play log is intentionally compact (fits GA4 event param limits) and
 * contains only information sufficient to verify consistency with the final
 * score. Strict anti-cheat is a non-goal.
 *
 * `PlayRecord` is a branded type that can only be obtained by passing
 * consistency validation, so every `PlayRecord` is valid by construction.
 * Untrusted data (e.g. reconstructed from GA4 dimensions) is `RawPlayRecord`.
 */

import { levelForScore } from "./level-design.ts";
import { v7 as uuidv7 } from "npm:uuid@11.1.0";

/** Current play log format version. Bump whenever its fields/layout change. */
export const PLAY_RECORD_VERSION = 1;

/** Upper bounds that keep any valid record's encoded play log within 100 chars. */
const MAX_SCORE = 1_000_000_000;
const MAX_LEVEL = 1000;
const MAX_CLEAR_COUNT = 1_000_000;
const MAX_TICKS = 10_000_000;

/** Persistent-ish per-browser player identifier substitute (UUIDv7). */
export type PlayerId = string;

/** Unvalidated record-shaped data (e.g. reconstructed from GA4 dimensions). */
export interface RawPlayRecord {
  version: number;
  playerId: PlayerId;
  score: number;
  level: number;
  /** Number of clear (formula resolution) events. */
  clearCount: number;
  /** Sum of score deltas from clears; must equal score for a legit run. */
  clearSum: number;
  /** Largest-magnitude single clear delta (signed; negative deltas reduce score). */
  maxClear: number;
  /** Number of automatic drop ticks consumed during play. */
  ticks: number;
  /** Play start time (epoch ms) so weekly rankings can bucket by play start
   *  even when a play crosses a week boundary. */
  startedAtMs: number;
}

/** Private runtime brand; only `validatePlayRecord` can attach it. */
const VALID_PLAY_RECORD: unique symbol = Symbol("validPlayRecord");
/** Records created by `validatedPlayRecord`; prevents forging the brand via symbols. */
const VALID_PLAY_RECORDS = new WeakSet<object>();

/** A play record that has passed consistency validation; always valid. */
export type PlayRecord = Readonly<RawPlayRecord> & {
  readonly [VALID_PLAY_RECORD]: true;
};

function isPlayRecord(value: unknown): value is PlayRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.isFrozen(value) &&
    VALID_PLAY_RECORDS.has(value) &&
    validatePlayRecord(value as RawPlayRecord).valid
  );
}

/** Construct a valid record from validated fields only; no type assertion needed. */
function validatedPlayRecord(fields: RawPlayRecord): PlayRecord {
  const record: RawPlayRecord & { [VALID_PLAY_RECORD]: true } = {
    version: fields.version,
    playerId: fields.playerId,
    score: fields.score,
    level: fields.level,
    clearCount: fields.clearCount,
    clearSum: fields.clearSum,
    maxClear: fields.maxClear,
    ticks: fields.ticks,
    startedAtMs: fields.startedAtMs,
    [VALID_PLAY_RECORD]: true,
  };
  // Non-enumerable brand: spread / Object.assign must not copy it to other objects.
  Object.defineProperty(record, VALID_PLAY_RECORD, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  Object.freeze(record);
  VALID_PLAY_RECORDS.add(record);
  return record;
}

export interface PlayLogSummary {
  version: number;
  level: number;
  clearCount: number;
  clearSum: number;
  maxClear: number;
  ticks: number;
  startedAtMs: number;
  checksum: string;
}

function toNum(n: number): number {
  if (!Number.isFinite(n)) return 0;
  // Keep a stable decimal precision (supports fractions and sqrt(2) bonuses).
  return Math.round(n * 1e6) / 1e6;
}

/** Canonical string used for checksum. Keep stable within a format version. */
export function canonicalPlayRecordString(record: RawPlayRecord): string {
  return [
    `v=${record.version}`,
    `p=${record.playerId}`,
    `s=${record.score}`,
    `l=${record.level}`,
    `n=${record.clearCount}`,
    `sum=${record.clearSum}`,
    `m=${record.maxClear}`,
    `t=${record.ticks}`,
    `d=${record.startedAtMs}`,
  ].join("|");
}

/** Small non-cryptographic checksum (FNV-1a 32-bit, hex). */
export function checksumPlayRecord(record: RawPlayRecord): string {
  const input = canonicalPlayRecordString(record);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // unsigned hex, 8 chars
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Compact play log string for GA4 custom dimension (<= 100 chars). */
export function encodePlayLog(record: PlayRecord): string {
  if (!isPlayRecord(record)) {
    throw new TypeError("encodePlayLog requires a validated PlayRecord");
  }
  const checksum = checksumPlayRecord(record);
  return `v${record.version}|l${record.level}|n${record.clearCount}|s${record.clearSum}|m${record.maxClear}|t${record.ticks}|d${record.startedAtMs}|k${checksum}`;
}

export function decodePlayLog(log: string): PlayLogSummary | null {
  // GA4 truncates string event parameters at 100 characters.
  if (typeof log !== "string" || log.length === 0 || log.length > 100) return null;
  const parts = log.split("|");
  const map = new Map<string, string>();
  for (const part of parts) {
    if (part.length === 0) continue;
    const idx = part.indexOf("=");
    if (idx >= 0) {
      map.set(part.slice(0, idx), part.slice(idx + 1));
      continue;
    }
    const m = /^([a-z])([\-0-9a-f.]+)$/i.exec(part);
    if (m) map.set(m[1], m[2]);
  }
  const get = (key: string): string | undefined => map.get(key);
  const v = Number(get("v"));
  const level = Number(get("l"));
  const clearCount = Number(get("n"));
  const clearSum = Number(get("s"));
  const maxClear = Number(get("m"));
  const ticks = Number(get("t"));
  const started = get("d");
  const startedAtMs = Number(started);
  const checksum = get("k");
  if (!checksum || started === undefined) return null;
  const nums = [v, level, clearCount, clearSum, maxClear, ticks, startedAtMs];
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return {
    version: Math.trunc(v),
    level: Math.trunc(level),
    clearCount: Math.trunc(clearCount),
    clearSum: Math.round(clearSum * 1e6) / 1e6,
    maxClear: Math.round(maxClear * 1e6) / 1e6,
    ticks: Math.trunc(ticks),
    startedAtMs: Math.trunc(startedAtMs),
    checksum,
  };
}

export type PlayRecordValidation =
  | {
    valid: true;
    reasons: string[];
    expectedChecksum: string;
    /** Guaranteed to satisfy all invariants. */
    record: PlayRecord;
  }
  | {
    valid: false;
    reasons: string[];
    expectedChecksum?: string;
    record?: undefined;
  };

/**
 * Check consistency of untrusted record-shaped data and brand it as a valid
 * `PlayRecord` on success. This is the anti-cheat logic (non-strict) intended
 * for aggregation-time use and for constructing records to send to GA4.
 */
export function validatePlayRecord(record: RawPlayRecord): PlayRecordValidation {
  if (typeof record !== "object" || record === null) {
    return { valid: false, reasons: ["invalid_record"] };
  }
  // Read every field once so getters cannot change values between checksum
  // computation, consistency checks and branding.
  const fields: RawPlayRecord = {
    version: record.version,
    playerId: record.playerId,
    score: record.score,
    level: record.level,
    clearCount: record.clearCount,
    clearSum: record.clearSum,
    maxClear: record.maxClear,
    ticks: record.ticks,
    startedAtMs: record.startedAtMs,
  };
  const reasons: string[] = [];
  const {
    version,
    playerId,
    score,
    level,
    clearCount,
    clearSum,
    maxClear,
    ticks,
    startedAtMs,
  } = fields;
  const expectedChecksum = checksumPlayRecord(fields);

  if (version !== PLAY_RECORD_VERSION) {
    reasons.push("unsupported_version");
  }
  // Plausible play start epoch ms (2020-01-01 .. 2100-01-01 UTC).
  if (
    !Number.isInteger(startedAtMs) ||
    startedAtMs < Date.UTC(2020, 0, 1) ||
    startedAtMs > Date.UTC(2100, 0, 1)
  ) {
    reasons.push("invalid_start_time");
  }
  if (typeof playerId !== "string" || !isUuidV7Like(playerId)) {
    reasons.push("invalid_player_id");
  }

  const numericFields: Record<string, number> = {
    score,
    level,
    clearCount,
    clearSum,
    maxClear,
    ticks,
  };
  for (const [name, value] of Object.entries(numericFields)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      reasons.push(`${name}_not_finite`);
    }
  }
  if (reasons.some((r) => r.endsWith("_not_finite"))) {
    return { valid: false, reasons, expectedChecksum };
  }

  // Diagonal clears produce sqrt(2)-scaled scores; allow decimal values.
  if (!Number.isFinite(score) || !Number.isFinite(clearSum) || !Number.isFinite(maxClear)) {
    reasons.push("score_not_finite");
  }
  if (!Number.isInteger(level) || !Number.isInteger(clearCount) || !Number.isInteger(ticks)) {
    reasons.push("not_integer");
  }
  if (clearCount < 0) reasons.push("negative_clear_count");
  if (ticks < 0) reasons.push("negative_ticks");
  if (Math.abs(score) > MAX_SCORE || Math.abs(clearSum) > MAX_SCORE || Math.abs(maxClear) > MAX_SCORE) {
    reasons.push("score_implausible");
  }
  if (clearCount > MAX_CLEAR_COUNT) reasons.push("clear_count_implausible");
  if (ticks > MAX_TICKS) reasons.push("ticks_implausible");
  if (Math.abs(clearSum - score) > 1e-9) reasons.push("score_sum_mismatch");
  if (clearCount === 0 && (score !== 0 || clearSum !== 0 || maxClear !== 0)) {
    reasons.push("score_without_clears");
  }
  if (clearCount > 0 && maxClear === 0 && score !== 0) {
    // a non-zero score with clears must have some non-zero max clear
    reasons.push("max_clear_missing");
  }
  if (clearCount === 1 && Math.abs(maxClear - clearSum) > 1e-9) {
    // a single clear is itself the largest-magnitude clear
    reasons.push("max_clear_mismatch");
  }
  if (clearCount > 0 && Math.abs(clearSum) > clearCount * Math.abs(maxClear) + 1e-9) {
    // no single clear can exceed the largest single-clear magnitude
    reasons.push("max_clear_too_small");
  }
  if (Math.abs(score) > clearCount * 100000) reasons.push("score_implausible");
  if (level < 0 || level > MAX_LEVEL) reasons.push("level_implausible");

  // Level/score sanity: score-derived level should not be wildly lower than reported.
  // (Reported level comes from game state; allow small mismatch but catch obvious fakes.)
  const expectedLevel = expectedLevelForScore(score);
  if (Math.abs(level - expectedLevel) > 3 && level < expectedLevel) {
    reasons.push("level_score_mismatch");
  }

  if (reasons.length > 0) return { valid: false, reasons, expectedChecksum };
  return {
    valid: true,
    reasons: [],
    expectedChecksum,
    record: validatedPlayRecord(fields),
  };
}

export type PlayLogValidation = PlayRecordValidation & {
  decoded?: PlayLogSummary;
};

/** Validate an encoded play log against a reported score/player id. */
export function validatePlayLog(
  log: string,
  reported: { score: number; playerId: string; level?: number },
): PlayLogValidation {
  const decoded = decodePlayLog(log);
  if (!decoded) return { valid: false, reasons: ["invalid_play_log"] };

  const candidate: RawPlayRecord = {
    version: decoded.version,
    playerId: reported.playerId,
    score: reported.score,
    level: reported.level ?? decoded.level,
    clearCount: decoded.clearCount,
    clearSum: decoded.clearSum,
    maxClear: decoded.maxClear,
    ticks: decoded.ticks,
    startedAtMs: decoded.startedAtMs,
  };
  const base = validatePlayRecord(candidate);
  const reasons = [...base.reasons];

  const reportedScore = Math.round(reported.score * 1e6) / 1e6;
  if (Math.abs(decoded.clearSum - reportedScore) > 1e-9) {
    if (!reasons.includes("score_sum_mismatch")) reasons.push("score_sum_mismatch");
  }
  if (reported.level !== undefined && decoded.level !== Math.trunc(reported.level)) {
    reasons.push("level_mismatch");
  }
  const expectedChecksum = checksumPlayRecord(candidate);
  if (decoded.checksum !== expectedChecksum) reasons.push("checksum_mismatch");

  if (!base.valid || reasons.length > 0) {
    return {
      valid: false,
      reasons: [...new Set(reasons)],
      decoded,
      expectedChecksum,
    };
  }
  return {
    valid: true,
    reasons: [],
    record: base.record,
    decoded,
    expectedChecksum,
  };
}

/** Raw `game_over` event parameters as delivered by GA4 (dimensions are strings). */
export interface GameOverEventParams {
  score?: string | number | null;
  player_id?: string | null;
  play_log?: string | null;
  level?: string | number | null;
}

/**
 * Validate a GA4 `game_over` event's custom dimensions against the play log.
 * Intended entry point for aggregation-time rejection (no aggregation here).
 */
export function validateGameOverEvent(
  params: GameOverEventParams | null | undefined,
): PlayLogValidation {
  if (!params) return { valid: false, reasons: ["missing_event_params"] };

  const rawScore = params.score;
  const score = typeof rawScore === "number"
    ? rawScore
    : typeof rawScore === "string" && rawScore.trim() !== ""
    ? Number(rawScore)
    : NaN;
  if (!Number.isFinite(score)) return { valid: false, reasons: ["invalid_score"] };

  const playLog = typeof params.play_log === "string" ? params.play_log : "";
  if (!playLog) return { valid: false, reasons: ["invalid_play_log"] };

  let level: number | undefined;
  const rawLevel = params.level;
  if (rawLevel !== undefined && rawLevel !== null && rawLevel !== "") {
    const parsed = typeof rawLevel === "number" ? rawLevel : Number(rawLevel);
    if (!Number.isInteger(parsed)) {
      return { valid: false, reasons: ["invalid_level"] };
    }
    level = parsed;
  }

  const playerId = typeof params.player_id === "string" ? params.player_id : "";
  return validatePlayLog(playLog, { score, playerId, level });
}

function isUuidV7Like(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/** Score->level policy used for validation (same policy as the game). */
export function expectedLevelForScore(score: number): number {
  return levelForScore(score);
}

/** Generate a real UUIDv7 string (RFC 9562) via npm:uuid. */
export function generateUuidV7(nowMs: number = Date.now()): string {
  return uuidv7({ msecs: Math.max(0, Math.floor(nowMs)) });
}

export const PLAYER_ID_STORAGE_KEY = "ochimono:player-id";
export const DEFAULT_PLAYER_NAME = "";
export const ANONYMOUS_PLAYER_NAME = "匿名";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function normalizePlayerName(name: string): string {
  let cleaned = "";
  for (const ch of name) {
    const code = ch.codePointAt(0) ?? 0;
    // Strip NUL/control chars and DEL used as delimiters / unsafe text.
    if (code <= 0x1f || code === 0x7f) continue;
    cleaned += ch;
  }
  const trimmed = cleaned.trim();
  // Empty name means anonymous (default). Keep it as empty string.
  return trimmed.length > 0 ? trimmed.slice(0, 24) : DEFAULT_PLAYER_NAME;
}

export function displayPlayerName(name: string): string {
  const normalized = normalizePlayerName(name);
  return normalized.length > 0 ? normalized : ANONYMOUS_PLAYER_NAME;
}

export function parseStoredPlayerId(
  raw: string | null | undefined,
): { id: string; name: string } | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const sep = raw.indexOf("\u0000");
  if (sep < 0) {
    if (isUuidV7Like(raw)) return { id: raw, name: DEFAULT_PLAYER_NAME };
    return null;
  }
  const id = raw.slice(0, sep);
  const name = raw.slice(sep + 1);
  if (!isUuidV7Like(id)) return null;
  return { id, name: normalizePlayerName(name) };
}

export function formatStoredPlayerId(id: string, name: string): string {
  const normalized = normalizePlayerName(name);
  // Anonymous/empty name: keep legacy UUID-only format (no NUL delimiter).
  if (normalized.length === 0) return id;
  return `${id}\u0000${normalized}`;
}

/** Get or create a persistent player ID (UUIDv7). */
export function getOrCreatePlayerId(
  storage: StorageLike | null = browserStorage(),
  nowMs: number = Date.now(),
): string {
  return getOrCreatePlayerIdentity(storage, nowMs).id;
}

/** Get or create a persistent player identity.
 *  Stored as `${UUIDv7}\u0000${playerName}` (NUL-delimited). */
export function getOrCreatePlayerIdentity(
  storage: StorageLike | null = browserStorage(),
  nowMs: number = Date.now(),
): { id: string; name: string } {
  if (storage) {
    try {
      const parsed = parseStoredPlayerId(storage.getItem(PLAYER_ID_STORAGE_KEY));
      if (parsed) {
        // Migrate legacy UUID-only value to combined format only when a name exists.
        const raw = storage.getItem(PLAYER_ID_STORAGE_KEY);
        const normalized = normalizePlayerName(parsed.name);
        if (raw !== null && raw.indexOf("\u0000") < 0 && normalized.length > 0) {
          try { storage.setItem(PLAYER_ID_STORAGE_KEY, formatStoredPlayerId(parsed.id, normalized)); } catch {}
        }
        return { id: parsed.id, name: normalized };
      }
    } catch {
      // ignore read errors
    }
  }
  const identity = { id: generateUuidV7(nowMs), name: DEFAULT_PLAYER_NAME };
  if (storage) {
    try {
      storage.setItem(PLAYER_ID_STORAGE_KEY, formatStoredPlayerId(identity.id, identity.name));
    } catch {
      // ignore write errors
    }
  }
  return identity;
}

export function setStoredPlayerName(
  name: string,
  storage: StorageLike | null = browserStorage(),
  nowMs: number = Date.now(),
): { id: string; name: string } {
  const current = getOrCreatePlayerIdentity(storage, nowMs);
  const next = { id: current.id, name: normalizePlayerName(name) };
  if (storage) {
    try {
      storage.setItem(PLAYER_ID_STORAGE_KEY, formatStoredPlayerId(next.id, next.name));
    } catch {
      // ignore
    }
  }
  return next;
}

export const HIGHSCORES_STORAGE_KEY = "ochimono:highscores";
export const MAX_HIGHSCORES = 5;

export interface HighScoreEntry {
  name: string;
  score: number;
  at: number;
  id?: string;
}

function isFiniteScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeHighScoreEntry(value: unknown): HighScoreEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!isFiniteScore(v.score)) return null;
  const at = isFiniteScore(v.at) ? Math.trunc(v.at) : 0;
  const name = typeof v.name === "string" ? normalizePlayerName(v.name) : DEFAULT_PLAYER_NAME;
  const id = typeof v.id === "string" && isUuidV7Like(v.id) ? v.id : undefined;
  return { name, score: toNum(v.score), at, ...(id ? { id } : {}) };
}

/**
 * Display string for a stored high score. √2-containing scores are irrational,
 * so they are shown as a 2-decimal approximation rather than a tenths fraction.
 */
export function formatHighScoreScore(score: number): string {
  if (!Number.isFinite(score)) return "0";
  if (Number.isInteger(score)) return String(score);
  const tenths = Math.round(score * 10);
  if (Math.abs(tenths - score * 10) < 1e-9) {
    const g = (a: number, b: number): number => b === 0 ? a : g(b, a % b);
    const gg = g(Math.abs(tenths), 10);
    const num = tenths / gg;
    const den = 10 / gg;
    if (den === 1) return String(num);
    return `${num}/${den}`;
  }
  return score.toFixed(2);
}

export function loadHighScores(
  storage: StorageLike | null = browserStorage(),
): HighScoreEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(HIGHSCORES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeHighScoreEntry)
      .filter((e): e is HighScoreEntry => e !== null)
      .sort((a, b) => b.score - a.score || b.at - a.at)
      .slice(0, MAX_HIGHSCORES);
  } catch {
    return [];
  }
}

export function saveHighScores(
  entries: HighScoreEntry[],
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  const normalized = entries
    .map(normalizeHighScoreEntry)
    .filter((e): e is HighScoreEntry => e !== null)
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .slice(0, MAX_HIGHSCORES);
  try {
    storage.setItem(HIGHSCORES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

export function addHighScore(
  entry: HighScoreEntry,
  storage: StorageLike | null = browserStorage(),
): HighScoreEntry[] {
  const scores = loadHighScores(storage);
  scores.push({
    name: normalizePlayerName(entry.name),
    score: toNum(entry.score),
    at: Math.trunc(entry.at),
    ...(entry.id && isUuidV7Like(entry.id) ? { id: entry.id } : {}),
  });
  const next = scores
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .slice(0, MAX_HIGHSCORES);
  saveHighScores(next, storage);
  return next;
}


/** Mutable builder used during a play session. */
export class PlayRecordBuilder {
  readonly #startedAtMs: number;
  #clearCount = 0;
  #clearSum = 0;
  #maxClear = 0;
  #ticks = 0;

  constructor(startedAtMs: number = Date.now()) {
    this.#startedAtMs = startedAtMs;
  }

  recordClear(scoreDelta: number): void {
    const d = toNum(scoreDelta);
    this.#clearCount += 1;
    this.#clearSum = toNum(this.#clearSum + d);
    if (this.#clearCount === 1 || Math.abs(d) > Math.abs(this.#maxClear)) {
      this.#maxClear = d;
    }
  }

  recordTick(): void {
    this.#ticks += 1;
  }

  /** Snapshot for the current/final game state; null if the state is inconsistent. */
  snapshot(input: { playerId: string; score: number; level: number }): PlayRecord | null {
    const result = validatePlayRecord({
      version: PLAY_RECORD_VERSION,
      playerId: input.playerId,
      // Round score to the same precision as clearSum/maxClear so exact
      // Q(sqrt(2)) values satisfy the unchanged 1e-9 consistency check.
      score: toNum(input.score),
      level: input.level,
      clearCount: this.#clearCount,
      clearSum: this.#clearSum,
      maxClear: this.#maxClear,
      ticks: this.#ticks,
      startedAtMs: this.#startedAtMs,
    });
    return result.valid ? result.record : null;
  }
}
