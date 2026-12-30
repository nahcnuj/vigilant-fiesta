/**
 * Play record for GA4 custom dimensions and anti-cheat consistency checks.
 *
 * The play log is intentionally compact (fits GA4 event param limits) and
 * contains only information sufficient to verify consistency with the final
 * score. Strict anti-cheat is a non-goal.
 */

import { levelForScore } from "./level-design.ts";

export const PLAY_RECORD_VERSION = 1;

/** Persistent-ish per-browser player identifier substitute (UUIDv7). */
export type PlayerId = string;

export interface PlayRecord {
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
}

export interface PlayLogSummary {
  version: number;
  level: number;
  clearCount: number;
  clearSum: number;
  maxClear: number;
  ticks: number;
  checksum: string;
}

function toInt(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

function toNum(n: number): number {
  if (!Number.isFinite(n)) return 0;
  // Scores can include one decimal place from division (trunc to 0.1).
  return Math.round(n * 10) / 10;
}

function normalizeRecord(record: PlayRecord): PlayRecord {
  return {
    version: toInt(record.version),
    playerId: String(record.playerId ?? ""),
    score: toNum(record.score),
    level: toInt(record.level),
    clearCount: Math.max(0, toInt(record.clearCount)),
    clearSum: toNum(record.clearSum),
    maxClear: toNum(record.maxClear),
    ticks: Math.max(0, toInt(record.ticks)),
  };
}

/** Canonical string used for checksum. Keep stable. */
export function canonicalPlayRecordString(record: PlayRecord): string {
  const r = normalizeRecord(record);
  return [
    `v=${r.version}`,
    `p=${r.playerId}`,
    `s=${r.score}`,
    `l=${r.level}`,
    `n=${r.clearCount}`,
    `sum=${r.clearSum}`,
    `m=${r.maxClear}`,
    `t=${r.ticks}`,
  ].join("|");
}

/** Small non-cryptographic checksum (FNV-1a 32-bit, hex). */
export function checksumPlayRecord(record: PlayRecord): string {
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
  const r = normalizeRecord(record);
  const checksum = checksumPlayRecord(r);
  return `v${r.version}|l${r.level}|n${r.clearCount}|s${r.clearSum}|m${r.maxClear}|t${r.ticks}|k${checksum}`;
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
  const checksum = get("k");
  if (!checksum) return null;
  const nums = [v, level, clearCount, clearSum, maxClear, ticks];
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return {
    version: Math.trunc(v),
    level: Math.trunc(level),
    clearCount: Math.trunc(clearCount),
    clearSum: Math.round(clearSum * 10) / 10,
    maxClear: Math.round(maxClear * 10) / 10,
    ticks: Math.trunc(ticks),
    checksum,
  };
}

export interface PlayRecordValidation {
  valid: boolean;
  reasons: string[];
  expectedChecksum?: string;
}

/**
 * Validate consistency between a play record and its own log/score.
 * This is the anti-cheat logic (non-strict) intended for aggregation-time use.
 */
export function validatePlayRecord(record: PlayRecord): PlayRecordValidation {
  const r = normalizeRecord(record);
  const reasons: string[] = [];

  if (r.version !== PLAY_RECORD_VERSION) reasons.push("unsupported_version");
  if (!isUuidLike(r.playerId)) reasons.push("invalid_player_id");
  if (!Number.isFinite(record.score)) {
    reasons.push("score_not_finite");
  } else {
    const scaled = Math.round(record.score * 10);
    if (Math.abs(scaled - record.score * 10) > 1e-9) {
      reasons.push("score_not_tenth_precision");
    }
  }
  if (r.clearCount < 0) reasons.push("negative_clear_count");
  if (r.ticks < 0) reasons.push("negative_ticks");
  if (Math.abs(r.clearSum - r.score) > 1e-9) reasons.push("score_sum_mismatch");
  if (r.clearCount === 0 && r.score !== 0) reasons.push("score_without_clears");
  if (r.clearCount > 0 && r.maxClear === 0 && r.score !== 0) {
    // a non-zero score with clears must have some non-zero max clear
    reasons.push("max_clear_missing");
  }
  if (Math.abs(r.maxClear) > Math.abs(r.clearSum) && r.clearCount <= 1) {
    reasons.push("max_clear_exceeds_sum");
  }
  if (r.clearCount > 0 && Math.abs(r.score) > r.clearCount * 100000) {
    reasons.push("score_implausible");
  }
  if (r.level < 0 || r.level > 1000) reasons.push("level_implausible");

  // Level/score sanity: score-derived level should not be wildly lower than reported.
  // (Reported level comes from game state; allow small mismatch but catch obvious fakes.)
  const expectedLevel = expectedLevelForScore(r.score);
  if (Math.abs(r.level - expectedLevel) > 3 && r.level < expectedLevel) {
    reasons.push("level_score_mismatch");
  }

  const expectedChecksum = checksumPlayRecord(r);
  return { valid: reasons.length === 0, reasons, expectedChecksum };
}

export interface PlayLogValidation extends PlayRecordValidation {
  decoded?: PlayLogSummary;
}

/** Validate an encoded play log against a reported score/player id. */
export function validatePlayLog(
  log: string,
  reported: { score: number; playerId: string; level?: number },
): PlayLogValidation {
  const decoded = decodePlayLog(log);
  if (!decoded) return { valid: false, reasons: ["invalid_play_log"] };

  const record: PlayRecord = {
    version: decoded.version,
    playerId: reported.playerId,
    score: Math.round(reported.score * 10) / 10,
    level: reported.level ?? decoded.level,
    clearCount: decoded.clearCount,
    clearSum: decoded.clearSum,
    maxClear: decoded.maxClear,
    ticks: decoded.ticks,
  };
  const base = validatePlayRecord(record);
  const reasons = [...base.reasons];

  const reportedScore = Math.round(reported.score * 10) / 10;
  if (Math.abs(decoded.clearSum - reportedScore) > 1e-9) {
    if (!reasons.includes("score_sum_mismatch")) reasons.push("score_sum_mismatch");
  }
  if (reported.level !== undefined && decoded.level !== Math.trunc(reported.level)) {
    reasons.push("level_mismatch");
  }
  const expectedChecksum = checksumPlayRecord(record);
  if (decoded.checksum !== expectedChecksum) reasons.push("checksum_mismatch");

  return {
    valid: reasons.length === 0,
    reasons: [...new Set(reasons)],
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

function isUuidLike(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/** Score->level policy used for validation (same policy as the game). */
export function expectedLevelForScore(score: number): number {
  return levelForScore(score);
}

/** Generate a UUIDv7 string. Uses crypto.getRandomValues when available. */
export function generateUuidV7(nowMs: number = Date.now(), rng?: () => number): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues && !rng) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    const random = rng ?? Math.random;
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(random() * 256);
  }

  // timestamp (48-bit big-endian)
  let ts = Math.max(0, Math.floor(nowMs));
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }

  // version 7
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // variant RFC 4122
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const PLAYER_ID_STORAGE_KEY = "ochimono:player-id";

interface StorageLike {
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

/** Get or create a persistent player ID (UUIDv7). */
export function getOrCreatePlayerId(
  storage: StorageLike | null = browserStorage(),
  nowMs: number = Date.now(),
  rng?: () => number,
): string {
  if (storage) {
    try {
      const existing = storage.getItem(PLAYER_ID_STORAGE_KEY);
      if (existing && isUuidLike(existing)) return existing;
    } catch {
      // ignore read errors
    }
  }
  const id = generateUuidV7(nowMs, rng);
  if (storage) {
    try {
      storage.setItem(PLAYER_ID_STORAGE_KEY, id);
    } catch {
      // ignore write errors
    }
  }
  return id;
}

/** Mutable builder used during a play session. */
export class PlayRecordBuilder {
  #clearCount = 0;
  #clearSum = 0;
  #maxClear = 0;
  #ticks = 0;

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

  /** Snapshot for the current/final game state. */
  snapshot(input: { playerId: string; score: number; level: number }): PlayRecord {
    return normalizeRecord({
      version: PLAY_RECORD_VERSION,
      playerId: input.playerId,
      score: input.score,
      level: input.level,
      clearCount: this.#clearCount,
      clearSum: this.#clearSum,
      maxClear: this.#maxClear,
      ticks: this.#ticks,
    });
  }
}
