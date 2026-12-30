import { isE2e } from "./e2e.ts";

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
  /** Final level (also encoded in play log; sent for convenience). */
  level?: number;
}

/** Fire a GA `game_over` event when a game ends.
 *  When payload is provided, sends score/player_id/play_log/level as string
 *  parameters so GA4 registers them as event-scoped custom dimensions.
 */
export function sendGameOverEvent(payload?: GameOverEventPayload): void {
  if (!payload) {
    sendGaEvent("game_over");
    return;
  }
  sendGaEvent("game_over", {
    score: String(payload.score),
    player_id: payload.playerId,
    play_log: payload.playLog,
    ...(payload.level === undefined ? {} : { level: String(payload.level) }),
  });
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
