import {
  assertEquals,
  assertNotEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import {
  buildGlobalRankingView,
  formatRankingName,
  formatRankingScore,
  type GlobalRankingFile,
  isAnonymousDisplay,
  parseRankingFile,
  type RankingViewEntry,
  selectCurrentWeek,
  sortRankingViewEntries,
  splitRankingForDisplay,
} from "./global-ranking.ts";

const NOW = new Date("2026-12-30T12:00:00+09:00");

function sampleFile(): GlobalRankingFile {
  return {
    updatedAt: "2026-12-30T03:00:00.000Z",
    timezone: "Asia/Tokyo",
    weeks: [
      {
        start: "2026/12/27 00:00:00",
        end: "2027/01/02 23:59:59",
        ranking: [
          {
            rank: 1,
            playerId: "p1",
            score: 42.5,
            level: 3,
            playedAt: "2026/12/28 10:00:00",
          },
          {
            rank: 2,
            playerId: "p2",
            score: 30,
            level: 2,
            playedAt: "2026/12/29 10:00:00",
          },
          {
            rank: 3,
            playerId: "p3",
            score: 10,
            level: 1,
            playedAt: "2026/12/29 12:00:00",
          },
        ],
      },
      {
        start: "2026/12/20 00:00:00",
        end: "2026/12/26 23:59:59",
        ranking: [
          {
            rank: 1,
            playerId: "p4",
            score: 99,
            level: 5,
            playedAt: "2026/12/21 10:00:00",
          },
        ],
      },
    ],
  };
}

Deno.test("parseRankingFile accepts generated ranking.json and rejects invalid data", () => {
  assertEquals(parseRankingFile(sampleFile()), sampleFile());
  assertEquals(parseRankingFile(null), null);
  assertEquals(parseRankingFile({}), null);
  assertEquals(parseRankingFile({ weeks: "bad" }), null);
  assertEquals(
    parseRankingFile({
      weeks: [{ start: "a", end: "b", ranking: [{ rank: 1 }] }],
    }),
    null,
  );
});

Deno.test("selectCurrentWeek picks the Sunday-start JST week containing now", () => {
  const week = selectCurrentWeek(sampleFile(), NOW);
  assertEquals(week?.start, "2026/12/27 00:00:00");
  assertEquals(week?.ranking.length, 3);
  assertEquals(selectCurrentWeek({ ...sampleFile(), weeks: [] }, NOW), null);
});

Deno.test("buildGlobalRankingView marks all other players anonymous and ranks self by score", () => {
  const view = buildGlobalRankingView(sampleFile(), NOW, {
    playerId: "p2",
    name: "Alice",
    score: 50,
    level: 2,
    playedAt: "2026/12/30 11:00:00",
  });
  assertEquals(view.map((e) => [e.rank, e.playerId, e.score, e.name, e.self]), [
    [1, "p2", 50, "Alice", true],
    [2, "p1", 42.5, "", false],
    [3, "p3", 10, "", false],
  ]);
});

Deno.test("buildGlobalRankingView keeps a better stored score for self but highlights it", () => {
  const view = buildGlobalRankingView(sampleFile(), NOW, {
    playerId: "p2",
    name: "Alice",
    score: 5,
    level: 1,
    playedAt: "2026/12/30 11:00:00",
  });
  assertEquals(view.map((e) => [e.rank, e.playerId, e.score, e.self]), [
    [1, "p1", 42.5, false],
    [2, "p2", 30, true],
    [3, "p3", 10, false],
  ]);
  assertEquals(view[1].name, "Alice");
});

Deno.test("buildGlobalRankingView appends self when not yet in ranking.json", () => {
  const view = buildGlobalRankingView(sampleFile(), NOW, {
    playerId: "new-player",
    name: "",
    score: 25,
    level: 1,
    playedAt: "2026/12/30 11:00:00",
  });
  assertEquals(view.map((e) => [e.rank, e.score, e.self]), [
    [1, 42.5, false],
    [2, 30, false],
    [3, 25, true],
    [4, 10, false],
  ]);
});

Deno.test("sortRankingViewEntries uses score desc, playedAt asc, level desc, playerId asc", () => {
  const entries: RankingViewEntry[] = [
    {
      rank: 0,
      playerId: "b",
      name: "",
      score: 10,
      playedAt: "2026/12/28 10:00:00",
      level: 1,
      self: false,
    },
    {
      rank: 0,
      playerId: "a",
      name: "",
      score: 10,
      playedAt: "2026/12/28 10:00:00",
      level: 2,
      self: false,
    },
    {
      rank: 0,
      playerId: "c",
      name: "",
      score: 10,
      playedAt: "2026/12/27 10:00:00",
      level: 1,
      self: false,
    },
    {
      rank: 0,
      playerId: "d",
      name: "",
      score: 20,
      playedAt: "2026/12/27 10:00:00",
      level: 1,
      self: false,
    },
  ];
  assertEquals(
    sortRankingViewEntries(entries).map((e) => [e.rank, e.playerId]),
    [[1, "d"], [2, "c"], [3, "a"], [4, "b"]],
  );
});

Deno.test("formatRankingScore always shows two decimals regardless of level", () => {
  assertEquals(formatRankingScore(0), "0.00");
  assertEquals(formatRankingScore(42), "42.00");
  assertEquals(formatRankingScore(1.5), "1.50");
  assertEquals(formatRankingScore(0.33333), "0.33");
  assertEquals(formatRankingScore(-4), "-4.00");
  assertEquals(formatRankingScore(NaN), "0.00");
});

Deno.test("formatRankingName calls self あなた only when anonymous, others Anonymous when anonymous", () => {
  assertEquals(formatRankingName({ name: "", self: true }), "あなた");
  assertEquals(formatRankingName({ name: "Alice", self: true }), "Alice");
  assertEquals(formatRankingName({ name: "", self: false }), "Anonymous");
  assertEquals(formatRankingName({ name: "Bob", self: false }), "Bob");
  assertEquals(isAnonymousDisplay({ name: "", self: false }), true);
  assertEquals(isAnonymousDisplay({ name: "Bob", self: false }), false);
  assertEquals(isAnonymousDisplay({ name: "", self: true }), false);
  assertNotEquals(formatRankingName({ name: "", self: true }), "Anonymous");
});


Deno.test("splitRankingForDisplay shows top 5 and keeps rest below without duplication", () => {
  const entries: RankingViewEntry[] = Array.from({ length: 11 }, (_, i) => ({
    rank: i + 1,
    playerId: `p${i + 1}`,
    name: `P${i + 1}`,
    score: 100 - i,
    playedAt: `2026/12/28 10:0${Math.min(i,9)}:00`,
    level: 1,
    self: i === 9,
  }));
  const { top, rest } = splitRankingForDisplay(entries, 5);
  assertEquals(top.map((e) => e.rank), [1, 2, 3, 4, 5]);
  assertEquals(rest.map((e) => e.rank), [6, 7, 8, 9, 10, 11]);
  assertEquals(rest[4]?.self, true);
  const ids = [...top, ...rest].map((e) => e.playerId);
  assertEquals(new Set(ids).size, ids.length);
});

Deno.test("splitRankingForDisplay handles fewer rows than topN and zero topN", () => {
  const entries: RankingViewEntry[] = [
    { rank: 0, playerId: "a", name: "A", score: 10, self: false },
    { rank: 0, playerId: "b", name: "B", score: 5, self: false },
  ];
  const small = splitRankingForDisplay(entries, 5);
  assertEquals(small.top.map((e) => e.playerId), ["a", "b"]);
  assertEquals(small.rest, []);
  const zero = splitRankingForDisplay(entries, 0);
  assertEquals(zero.top, []);
  assertEquals(zero.rest.map((e) => e.playerId), ["a", "b"]);
});
