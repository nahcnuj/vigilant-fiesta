import { assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import {
  sendGameOverEvent,
  sendPlayEvent,
  sendTutorialCompletedEvent,
  sendTutorialEvent,
} from "./analytics.ts";
import { generateUuidV7 } from "./play-record.ts";

const PLAYER_ID = generateUuidV7();

type GtagCall = unknown[];

function withGtag(search: string, fn: () => void): GtagCall[] {
  const g = globalThis as unknown as { location?: unknown; gtag?: unknown };
  const prevLoc = g.location;
  const prevGtag = g.gtag;
  const calls: GtagCall[] = [];
  Object.defineProperty(globalThis, "location", {
    value: { search },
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

function assertSingleEvent(name: string, fn: () => void): void {
  const calls = withGtag("", fn);
  assertEquals(calls.length, 1);
  assertEquals(calls[0][0], "event");
  assertEquals(calls[0][1], name);
}

Deno.test("sendPlayEvent calls gtag when not e2e", () => {
  assertSingleEvent("play", sendPlayEvent);
});

Deno.test("sendTutorialEvent calls gtag when not e2e", () => {
  assertSingleEvent("tutorial", sendTutorialEvent);
});

Deno.test("sendTutorialCompletedEvent calls gtag when not e2e", () => {
  assertSingleEvent("tutorial_completed", sendTutorialCompletedEvent);
});

Deno.test("sendGameOverEvent calls gtag when not e2e", () => {
  assertSingleEvent("game_over", sendGameOverEvent);
});

Deno.test("sendGameOverEvent sends score/player_id/play_log custom dimensions", () => {
  const calls = withGtag("", () =>
    sendGameOverEvent({
      score: 123,
      playerId: PLAYER_ID,
      playLog: "v1|l2|n3|s123|m50|t99|kdeadbeef",
    })
  );
  assertEquals(calls.length, 1);
  assertEquals(calls[0][0], "event");
  assertEquals(calls[0][1], "game_over");
  assertEquals(calls[0][2], {
    score: "123",
    player_id: PLAYER_ID,
    play_log: "v1|l2|n3|s123|m50|t99|kdeadbeef",
  });
});

Deno.test("analytics events are skipped under e2e", () => {
  for (const fn of [sendPlayEvent, sendTutorialEvent, sendTutorialCompletedEvent, sendGameOverEvent]) {
    assertEquals(withGtag("?e2e=1", fn).length, 0);
  }
});
