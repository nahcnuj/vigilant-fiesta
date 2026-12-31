/**
 * Tests for the GA4 -> ranking.json aggregation script.
 * Uses real play-record validation with generated UUIDv7 player IDs.
 */
import {
  assert,
  assertEquals,
  assertMatch,
  assertRejects,
  assertStringIncludes,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import {
  encodePlayLog,
  expectedLevelForScore,
  generateUuidV7,
  PLAY_RECORD_VERSION,
  validatePlayRecord,
} from "../src/play-record.ts";
import {
  buildRanking,
  buildRunReportRequest,
  buildWeeklyRankings,
  createRankingFile,
  defaultDateRange,
  fetchGa4Rows,
  formatRankingFile,
  GA4_API_HOST,
  generateRankingFile,
  getRecentWeekWindows,
  getWeekWindowContaining,
} from "./fetch-ranking.ts";

function jstDateTimeMs(dateHourMinute: string): number {
  // dateHourMinute is YYYYMMDDHHmm in JST.
  const y = dateHourMinute.slice(0, 4);
  const mo = dateHourMinute.slice(4, 6);
  const d = dateHourMinute.slice(6, 8);
  const h = dateHourMinute.slice(8, 10);
  const mi = dateHourMinute.slice(10, 12);
  return Date.parse(`${y}-${mo}-${d}T${h}:${mi}:00+09:00`);
}

function ga4Row(
  score: number,
  playerId: string,
  level: number = expectedLevelForScore(score),
  date = "20261230",
  dateHourMinute = `${date}1200`,
  startedAtMs?: number,
) {
  const result = validatePlayRecord({
    version: PLAY_RECORD_VERSION,
    playerId,
    score,
    level,
    clearCount: 1,
    clearSum: score,
    maxClear: score,
    ticks: 10,
    startedAtMs: startedAtMs ?? jstDateTimeMs(dateHourMinute),
  });
  assert(result.valid, result.reasons.join(", "));
  return {
    dimensionValues: [
      { value: playerId },
      { value: String(score) },
      { value: encodePlayLog(result.record) },
      { value: "/vigilant-fiesta/" },
    ],
  };
}

function playerIdAt(index: number): string {
  return generateUuidV7(Date.UTC(2026, 0, 1) + index * 1000);
}

function mockFetch(responses: ReturnType<typeof ga4Row>[][]): {
  calls: {
    url: string;
    init?: RequestInit;
    body: ReturnType<typeof buildRunReportRequest>;
  }[];
  fetchImpl: typeof fetch;
} {
  const calls: {
    url: string;
    init?: RequestInit;
    body: ReturnType<typeof buildRunReportRequest>;
  }[] = [];
  let index = 0;
  const fetchImpl = (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const rows = responses[index++] ?? [];
    calls.push({
      url: String(input),
      init,
      body: JSON.parse(String(init?.body)) as ReturnType<
        typeof buildRunReportRequest
      >,
    });
    return Promise.resolve(
      new Response(JSON.stringify({ rows }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  };
  return { calls, fetchImpl: fetchImpl as typeof fetch };
}

const WEDNESDAY_JST = new Date("2026-12-30T00:00:00+09:00");

Deno.test("getWeekWindowContaining returns Sunday-start JST week including the day", () => {
  // 2026/12/30 Wed JST -> week 2026/12/27 Sun 00:00:00 to 2027/01/02 Sat 23:59:59
  assertEquals(getWeekWindowContaining(new Date("2026-12-30T12:34:56Z")), {
    start: "2026/12/27 00:00:00",
    end: "2027/01/02 23:59:59",
    startDate: "2026-12-27",
    endDate: "2027-01-02",
  });
  // Sunday itself starts the same week, not the previous one.
  assertEquals(
    getWeekWindowContaining(new Date("2026-12-27T00:00:00+09:00")).start,
    "2026/12/27 00:00:00",
  );
});

Deno.test("getRecentWeekWindows returns 4 weeks newest-first including current week", () => {
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 4);
  assertEquals(windows.map((w) => [w.startDate, w.endDate]), [
    ["2026-12-27", "2027-01-02"],
    ["2026-12-20", "2026-12-26"],
    ["2026-12-13", "2026-12-19"],
    ["2026-12-06", "2026-12-12"],
  ]);
  assertEquals(windows[0].start, "2026/12/27 00:00:00");
  assertEquals(windows[0].end, "2027/01/02 23:59:59");
  assertEquals(windows[3].start, "2026/12/06 00:00:00");
  assertEquals(windows[3].end, "2026/12/12 23:59:59");
});

Deno.test("defaultDateRange spans the 4 weeks but stops at today", () => {
  assertEquals(defaultDateRange(WEDNESDAY_JST), {
    startDate: "2026-12-06",
    endDate: "2026-12-30",
  });
});

Deno.test("buildRunReportRequest filters game_over on the game's page path with date range", () => {
  const req = buildRunReportRequest(0, {
    startDate: "2026-12-06",
    endDate: "2026-12-30",
  });
  assertEquals(req.dateRanges, [{
    startDate: "2026-12-06",
    endDate: "2026-12-30",
  }]);
  assertEquals(
    req.dimensions.map((d) => d.name),
    [
      "customEvent:player_id",
      "customEvent:score",
      "customEvent:play_log",
      "pagePath",
    ],
  );
  assertEquals(req.metrics, [{ name: "eventCount" }]);
  assertEquals(req.limit, 10000);
  assertEquals(req.offset, 0);
  assertEquals(req.dimensionFilter, {
    andGroup: {
      expressions: [
        {
          filter: {
            fieldName: "eventName",
            stringFilter: { matchType: "EXACT", value: "game_over" },
          },
        },
        {
          filter: {
            fieldName: "pagePath",
            stringFilter: {
              matchType: "BEGINS_WITH",
              value: "/vigilant-fiesta",
            },
          },
        },
      ],
    },
  });
  assertEquals(
    buildRunReportRequest(10000, {
      startDate: "2026-12-06",
      endDate: "2026-12-30",
    }).offset,
    10000,
  );
});

Deno.test("buildRanking keeps the best valid score per player, sorted descending", () => {
  const p1 = playerIdAt(1);
  const p2 = playerIdAt(2);
  const p3 = playerIdAt(3);
  const validRow = ga4Row(
    10,
    p1,
    expectedLevelForScore(10),
    "20261230",
    "202612301000",
  );
  const tampered = {
    dimensionValues: [
      validRow.dimensionValues[0],
      { value: "999999" },
      validRow.dimensionValues[2],
      validRow.dimensionValues[3],
    ],
  };

  const ranking = buildRanking([
    ga4Row(10, p1, expectedLevelForScore(10), "20261230", "202612300900"),
    ga4Row(42.5, p2, expectedLevelForScore(42.5), "20261230", "202612301100"),
    ga4Row(20, p1, expectedLevelForScore(20), "20261230", "202612301200"), // newer best for p1
    ga4Row(5, p3, expectedLevelForScore(5), "20261230", "202612301300"),
    tampered, // inflated score fails validateGameOverEvent
    {
      dimensionValues: [
        { value: "(not set)" },
        { value: "(not set)" },
        { value: "(not set)" },
        { value: "/vigilant-fiesta/" },
      ],
    },
    { dimensionValues: [] },
  ]);

  assertEquals(ranking, [
    {
      rank: 1,
      playerId: p2,
      score: 42.5,
      level: expectedLevelForScore(42.5),
      playedAt: "2026/12/30 11:00:00",
    },
    {
      rank: 2,
      playerId: p1,
      score: 20,
      level: expectedLevelForScore(20),
      playedAt: "2026/12/30 12:00:00",
    },
    {
      rank: 3,
      playerId: p3,
      score: 5,
      level: expectedLevelForScore(5),
      playedAt: "2026/12/30 13:00:00",
    },
  ]);
});

Deno.test("buildWeeklyRankings groups rows by Sunday-start JST week and keeps 4 weeks", () => {
  const p1 = playerIdAt(1);
  const p2 = playerIdAt(2);
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 4);
  const rows = [
    ga4Row(10, p1, expectedLevelForScore(10), "20261230", "202612301000"), // current week
    ga4Row(20, p2, expectedLevelForScore(20), "20261227", "202612270100"), // current week start (Sun)
    ga4Row(99, p1, expectedLevelForScore(99), "20261220", "202612201500"), // previous week
    ga4Row(50, p1, expectedLevelForScore(50), "20261205", "202612051500"), // too old (before 4th week)
  ];

  const weekly = buildWeeklyRankings(rows, windows);
  assertEquals(weekly.length, 4);
  assertEquals(weekly[0].start, "2026/12/27 00:00:00");
  assertEquals(weekly[0].end, "2027/01/02 23:59:59");
  assertEquals(
    weekly[0].ranking.map((r) => [r.playerId, r.score, r.playedAt]),
    [[p2, 20, "2026/12/27 01:00:00"], [p1, 10, "2026/12/30 10:00:00"]],
  );
  assertEquals(
    weekly[1].ranking.map((r) => [r.playerId, r.score, r.playedAt]),
    [[p1, 99, "2026/12/20 15:00:00"]],
  );
  assertEquals(weekly[2].ranking, []);
  assertEquals(weekly[3].ranking, []);
});

Deno.test("buildWeeklyRankings keeps best score per player per week", () => {
  const p1 = playerIdAt(1);
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 4);
  const rows = [
    ga4Row(10, p1, expectedLevelForScore(10), "20261228", "202612280900"),
    ga4Row(30, p1, expectedLevelForScore(30), "20261229", "202612291000"),
  ];
  const weekly = buildWeeklyRankings(rows, windows);
  assertEquals(weekly[0].ranking, [
    {
      rank: 1,
      playerId: p1,
      score: 30,
      level: expectedLevelForScore(30),
      playedAt: "2026/12/29 10:00:00",
    },
  ]);
  assertEquals(weekly[1].ranking, []);
  assertEquals(weekly[2].ranking, []);
  assertEquals(weekly[3].ranking, []);
});

Deno.test("buildWeeklyRankings buckets by play start time when crossing week boundary", () => {
  const p1 = playerIdAt(1);
  const p2 = playerIdAt(2);
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 4);
  // Started Sat 2026-12-26 23:50:00 JST, but event recorded on Sun 2026-12-27 (next week).
  const startedBeforeBoundary = Date.parse("2026-12-26T23:50:00+09:00");
  // Started after boundary (Sun 00:10 JST), event same day.
  const startedAfterBoundary = Date.parse("2026-12-27T00:10:00+09:00");
  const rows = [
    ga4Row(
      10,
      p1,
      expectedLevelForScore(10),
      "20261227",
      "202612270005",
      startedBeforeBoundary,
    ),
    ga4Row(
      20,
      p2,
      expectedLevelForScore(20),
      "20261227",
      "202612270020",
      startedAfterBoundary,
    ),
  ];

  const weekly = buildWeeklyRankings(rows, windows);
  // p1 belongs to the previous week (week starting 2026-12-20) because play started then.
  assertEquals(
    weekly[1].ranking.map((r) => [r.playerId, r.score, r.playedAt]),
    [[p1, 10, "2026/12/26 23:50:00"]],
  );
  // p2 belongs to the current week (week starting 2026-12-27).
  assertEquals(
    weekly[0].ranking.map((r) => [r.playerId, r.score, r.playedAt]),
    [[p2, 20, "2026/12/27 00:10:00"]],
  );
});

Deno.test("buildWeeklyRankings ignores rows without a valid startedAtMs", () => {
  const p1 = playerIdAt(1);
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 4);
  const rows = [{
    dimensionValues: [
      { value: p1 },
      { value: "10" },
      { value: `v1|l2|n1|s10|m10|t1|k${"0".repeat(8)}` },
      { value: "/vigilant-fiesta/" },
    ],
  }];
  const weekly = buildWeeklyRankings(rows, windows);
  for (const week of weekly) assertEquals(week.ranking, []);
});

Deno.test("buildRanking orders same score by playedAt ascending (older first)", () => {
  const p1 = playerIdAt(1);
  const p2 = playerIdAt(2);
  const p3 = playerIdAt(3);
  const rows = [
    ga4Row(100, p1, expectedLevelForScore(100), "20261230", "202612301200"),
    ga4Row(100, p2, expectedLevelForScore(100), "20261230", "202612300900"),
    ga4Row(100, p3, expectedLevelForScore(100), "20261230", "202612301500"),
  ];
  const ranking = buildRanking(rows);
  assertEquals(ranking.map((r) => [r.rank, r.playerId, r.playedAt]), [
    [1, p2, "2026/12/30 09:00:00"],
    [2, p1, "2026/12/30 12:00:00"],
    [3, p3, "2026/12/30 15:00:00"],
  ]);
});

Deno.test("buildRanking keeps earliest playedAt for same player's same best score", () => {
  const p1 = playerIdAt(1);
  const rows = [
    ga4Row(50, p1, expectedLevelForScore(50), "20261230", "202612301500"),
    ga4Row(50, p1, expectedLevelForScore(50), "20261230", "202612300800"),
  ];
  const ranking = buildRanking(rows);
  assertEquals(ranking, [
    {
      rank: 1,
      playerId: p1,
      score: 50,
      level: expectedLevelForScore(50),
      playedAt: "2026/12/30 08:00:00",
    },
  ]);
});

Deno.test("createRankingFile / formatRankingFile emit weekly ranking JSON", () => {
  const p1 = playerIdAt(1);
  const updatedAt = "2026-12-30T00:00:00.000Z";
  const windows = getRecentWeekWindows(WEDNESDAY_JST, 1);
  const file = createRankingFile(
    buildWeeklyRankings(
      [ga4Row(7, p1, expectedLevelForScore(7), "20261230", "202612301234")],
      windows,
    ),
    updatedAt,
  );
  assertEquals(file.timezone, "Asia/Tokyo");
  assertEquals(file.updatedAt, updatedAt);
  assertEquals(file.weeks.length, 1);
  assertEquals(file.weeks[0].start, "2026/12/27 00:00:00");
  assertEquals(file.weeks[0].end, "2027/01/02 23:59:59");
  assertEquals(file.weeks[0].ranking, [{
    rank: 1,
    playerId: p1,
    score: 7,
    level: expectedLevelForScore(7),
    playedAt: "2026/12/30 12:34:00",
  }]);
  assertEquals(formatRankingFile(file), JSON.stringify(file, null, 2) + "\n");
});

Deno.test("fetchGa4Rows calls runReport with bearer token and paginates offsets", async () => {
  const firstPage = Array.from(
    { length: 10000 },
    () => ga4Row(1, playerIdAt(1), expectedLevelForScore(1), "20261230"),
  );
  const lastPage = [
    ga4Row(3, playerIdAt(2), expectedLevelForScore(3), "20261230"),
  ];
  const { calls, fetchImpl } = mockFetch([firstPage, lastPage]);
  const dateRange = { startDate: "2026-12-06", endDate: "2026-12-30" };

  const rows = await fetchGa4Rows({
    propertyId: "123456789",
    accessToken: "test-access-token",
    fetchImpl,
    dateRange,
  });

  assertEquals(rows.length, 10001);
  assertEquals(calls.length, 2);
  assertEquals(
    calls[0].url,
    `https://${GA4_API_HOST}/v1beta/properties/123456789:runReport`,
  );
  assertEquals(calls[0].init?.method, "POST");
  assertEquals(
    (calls[0].init?.headers as Record<string, string>).Authorization,
    "Bearer test-access-token",
  );
  assertEquals(calls[0].body.dateRanges, [dateRange]);
  assertEquals(calls[0].body.offset, 0);
  assertEquals(calls[1].body.offset, 10000);
});

Deno.test("fetchGa4Rows throws on API error without leaking the access token", async () => {
  const fetchImpl = (() =>
    Promise.resolve(
      new Response("forbidden", { status: 403 }),
    )) as typeof fetch;

  await assertRejects(
    () =>
      fetchGa4Rows({
        propertyId: "123",
        accessToken: "secret-token",
        fetchImpl,
      }),
    Error,
    "403",
  );
});

Deno.test("generateRankingFile writes weekly aggregated JSON to the output path", async () => {
  const p1 = playerIdAt(1);
  const { calls, fetchImpl } = mockFetch([[
    ga4Row(15, p1, expectedLevelForScore(15), "20261230"),
  ]]);
  let writtenPath = "";
  let writtenContent = "";

  const file = await generateRankingFile({
    propertyId: "123",
    accessToken: "token",
    fetchImpl,
    updatedAt: "2026-12-30T00:00:00.000Z",
    now: WEDNESDAY_JST,
    writeFile: (path, content) => {
      writtenPath = path;
      writtenContent = content;
      return Promise.resolve();
    },
  });

  assertEquals(writtenPath, "public/ranking.json");
  assertEquals(calls[0].body.dateRanges, [{
    startDate: "2026-12-06",
    endDate: "2026-12-30",
  }]);
  assertStringIncludes(writtenContent, `"timezone": "Asia/Tokyo"`);
  assertStringIncludes(writtenContent, `"start": "2026/12/27 00:00:00"`);
  assertStringIncludes(writtenContent, `"end": "2027/01/02 23:59:59"`);
  assertMatch(writtenContent, /"rank": 1/);
  assertEquals(file.weeks.length, 4);
  assertEquals(file.weeks[0].ranking[0].playerId, p1);
  assertEquals(file.weeks[0].ranking[0].score, 15);
  assertEquals(file.weeks[0].ranking[0].playedAt, "2026/12/30 12:00:00");
  assertEquals(file.weeks[1].ranking, []);
});

Deno.test("generateRankingFile emits empty weekly rankings when GA4 omits rows", async () => {
  const fetchImpl = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ rowCount: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )) as typeof fetch;
  let writtenContent = "";

  const file = await generateRankingFile({
    propertyId: "123",
    accessToken: "token",
    fetchImpl,
    updatedAt: "2026-12-30T00:00:00.000Z",
    now: WEDNESDAY_JST,
    writeFile: (_path, content) => {
      writtenContent = content;
      return Promise.resolve();
    },
  });

  assertEquals(file.updatedAt, "2026-12-30T00:00:00.000Z");
  assertEquals(file.timezone, "Asia/Tokyo");
  assertEquals(file.weeks.length, 4);
  assert(file.weeks.every((w) => w.ranking.length === 0));
  assertEquals(file.weeks[0].start, "2026/12/27 00:00:00");
  assertEquals(file.weeks[0].end, "2027/01/02 23:59:59");
  assertEquals(JSON.parse(writtenContent).weeks.length, 4);
});

Deno.test("fetch-ranking.ts exposes only constants and functions", async () => {
  const text = await Deno.readTextFile(
    new URL("./fetch-ranking.ts", import.meta.url),
  );
  const exportKinds = [...text.matchAll(/^export\s+(\w+)/gm)].map((m) => m[1]);
  assert(exportKinds.length > 0);
  assertEquals(
    exportKinds.filter(
      (kind) => kind !== "const" && kind !== "function" && kind !== "async",
    ),
    [],
  );
  assertEquals(/^\s*export\s*(\{|\*)/m.test(text), false);
});
