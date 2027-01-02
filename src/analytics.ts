import { isE2e } from "./e2e.ts";
import { normalizePlayerName } from "./play-record.ts";

type GtagWindow = {
  gtag?: (...args: unknown[]) => void;
};

/** Send a GA event (skipped under ?e2e=1). */
function sendGaEvent(name: string, params?: Record<string, unknown>): void {
  if (isE2e()) return;
  const w = globalThis as unknown as GtagWindow;
  if (params && Object.keys(params).length > 0) {
    w.gtag?.("event", name, params);
  } else {
    w.gtag?.("event", name);
  }
}

/** Fire a GA `play` event when a session starts. */
export function sendPlayEvent(): void {
  sendGaEvent("play");
}

/** Fire a GA `tutorial` event when an instructed operation is completed.
 *  Pass the completed operation (or step) to send a distinct event per
 *  instructed operation (e.g. `tutorial_moveRight`). */
export function sendTutorialEvent(step?: string | number): void {
  if (step === undefined) {
    sendGaEvent("tutorial");
    return;
  }
  sendGaEvent(`tutorial_${step}`);
}

/** Fire a GA `tutorial_completed` event when the tutorial completes. */
export function sendTutorialCompletedEvent(): void {
  sendGaEvent("tutorial_completed");
}

export interface GameOverEventPayload {
  /** Final score. */
  score: number;
  /** UUIDv7 used as player identifier substitute. */
  playerId: string;
  /** Compact play log for consistency verification. */
  playLog: string;
  /** Player name; omitted when anonymous (empty after normalization). */
  playerName?: string;
}

/** Fire a GA `game_over` event when a game ends.
 *  When payload is provided, sends score/player_id/play_log (and player_name
 *  when named) as string parameters so GA4 registers them as event-scoped
 *  custom dimensions. GA4 does not preserve characters after NUL in event
 *  parameters, so `player_id` stays a bare UUIDv7 and the name is sent
 *  separately in `player_name`.
 */
export function sendGameOverEvent(payload?: GameOverEventPayload): void {
  if (!payload) {
    sendGaEvent("game_over");
    return;
  }
  const sep = payload.playerId.indexOf("\u0000");
  const playerId = sep < 0 ? payload.playerId : payload.playerId.slice(0, sep);
  const rawName = payload.playerName ??
    (sep >= 0 ? payload.playerId.slice(sep + 1) : "");
  const playerName = normalizePlayerName(rawName);
  const params: Record<string, string> = {
    score: String(payload.score),
    player_id: playerId,
    play_log: payload.playLog,
  };
  if (playerName.length > 0) params.player_name = playerName;
  sendGaEvent("game_over", params);
}

type TwqWindow = {
  twq?: (...args: unknown[]) => void;
};

/** Fire an X (Twitter) conversion event when a session starts (skipped under ?e2e=1). */
export function sendXEvent(score: number): void {
  if (isE2e()) return;
  const w = globalThis as unknown as TwqWindow;
  w.twq?.("event", "tw-ov0j6-ri9jk", { value: Math.max(1/20000, score/100000), currency: "USD" });
}
