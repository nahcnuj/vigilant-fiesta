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

const SAMPLE_PLAY_LOG = "v1|l2|n3|s123|m50|t99|kdeadbeef";

Deno.test("sendGameOverEvent sends score/player_id/play_log custom dimensions", () => {
  const calls = withGtag("", () =>
    sendGameOverEvent({
      score: 123,
      playerId: PLAYER_ID,
      playLog: SAMPLE_PLAY_LOG,
    })
  );
  assertEquals(calls.length, 1);
  assertEquals(calls[0][0], "event");
  assertEquals(calls[0][1], "game_over");
  assertEquals(calls[0][2], {
    score: "123",
    player_id: PLAYER_ID,
    play_log: SAMPLE_PLAY_LOG,
  });
});

Deno.test("sendGameOverEvent sends normalized player_name as a separate dimension", () => {
  const calls = withGtag("", () =>
    sendGameOverEvent({
      score: 123,
      playerId: PLAYER_ID,
      playLog: SAMPLE_PLAY_LOG,
      playerName: "@prona\u0000hnuj\u001f\u007f",
    })
  );
  assertEquals(calls.length, 1);
  assertEquals(calls[0][2], {
    score: "123",
    player_id: PLAYER_ID,
    play_log: SAMPLE_PLAY_LOG,
    player_name: "@pronahnuj",
  });
});

Deno.test("sendGameOverEvent caps player_name at 24 chars and omits it when anonymous", () => {
  const long = withGtag("", () =>
    sendGameOverEvent({
      score: 0,
      playerId: PLAYER_ID,
      playLog: SAMPLE_PLAY_LOG,
      playerName: `  ${"x".repeat(40)}  `,
    })
  );
  assertEquals((long[0][2] as Record<string, string>).player_name, "x".repeat(24));

  const anonymous = withGtag("", () =>
    sendGameOverEvent({
      score: 0,
      playerId: PLAYER_ID,
      playLog: SAMPLE_PLAY_LOG,
      playerName: "  \u0000 ",
    })
  );
  assertEquals(anonymous[0][2], {
    score: "0",
    player_id: PLAYER_ID,
    play_log: SAMPLE_PLAY_LOG,
  });
});

Deno.test("sendGameOverEvent splits a NUL-delimited playerId so GA4 gets a bare UUID and a name", () => {
  const calls = withGtag("", () =>
    sendGameOverEvent({
      score: 123,
      playerId: `${PLAYER_ID}\u0000@pronahcnuj`,
      playLog: SAMPLE_PLAY_LOG,
    })
  );
  assertEquals(calls[0][2], {
    score: "123",
    player_id: PLAYER_ID,
    play_log: SAMPLE_PLAY_LOG,
    player_name: "@pronahcnuj",
  });
});

Deno.test("analytics events are skipped under e2e", () => {
  for (const fn of [sendPlayEvent, sendTutorialEvent, sendTutorialCompletedEvent, sendGameOverEvent]) {
    assertEquals(withGtag("?e2e=1", fn).length, 0);
  }
});
