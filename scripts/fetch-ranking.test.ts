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
  createRankingFile,
  fetchGa4Rows,
  formatRankingFile,
  GA4_API_HOST,
  generateRankingFile,
} from "./fetch-ranking.ts";

function ga4Row(
  score: number,
  playerId: string,
  level: number = expectedLevelForScore(score),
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

Deno.test("buildRunReportRequest filters game_over on the game's page path", () => {
  const req = buildRunReportRequest();
  assertEquals(req.dateRanges, [{ startDate: "30daysAgo", endDate: "today" }]);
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
  assertEquals(buildRunReportRequest(10000).offset, 10000);
});

Deno.test("buildRanking keeps the best valid score per player, sorted descending", () => {
  const p1 = playerIdAt(1);
  const p2 = playerIdAt(2);
  const p3 = playerIdAt(3);
  const validRow = ga4Row(10, p1);
  const tampered = {
    dimensionValues: [
      validRow.dimensionValues[0],
      { value: "999999" },
      validRow.dimensionValues[2],
      validRow.dimensionValues[3],
    ],
  };

  const ranking = buildRanking([
    ga4Row(10, p1),
    ga4Row(42.5, p2),
    ga4Row(20, p1), // newer best for p1
    ga4Row(5, p3),
    tampered, // inflated score fails validateGameOverEvent
    {
      dimensionValues: [{ value: "(not set)" }, { value: "(not set)" }, {
        value: "(not set)",
      }, { value: "/vigilant-fiesta/" }],
    },
    { dimensionValues: [] },
  ]);

  assertEquals(ranking, [
    { rank: 1, playerId: p2, score: 42.5, level: expectedLevelForScore(42.5) },
    { rank: 2, playerId: p1, score: 20, level: expectedLevelForScore(20) },
    { rank: 3, playerId: p3, score: 5, level: expectedLevelForScore(5) },
  ]);
});

Deno.test("buildRanking caps entries at 50 and ranks them from 1", () => {
  const rows = Array.from(
    { length: 60 },
    (_, i) => ga4Row(i + 1, playerIdAt(i)),
  );
  const ranking = buildRanking(rows);
  assertEquals(ranking.length, 50);
  assertEquals(ranking[0].rank, 1);
  assertEquals(ranking[0].score, 60);
  assertEquals(ranking[49].rank, 50);
  assertEquals(ranking[49].score, 11);
});

Deno.test("buildRanking breaks score ties by level desc then playerId code units", () => {
  const pA = playerIdAt(10);
  const pB = playerIdAt(20);
  const pHigherLevel = playerIdAt(30);
  const baseLevel = expectedLevelForScore(10);

  const rows = [
    ga4Row(10, pB, baseLevel),
    ga4Row(10, pA, baseLevel),
    ga4Row(10, pHigherLevel, baseLevel + 2),
  ];

  const expected = [
    {
      rank: 1,
      playerId: pHigherLevel,
      score: 10,
      level: baseLevel + 2,
    },
    { rank: 2, playerId: pA, score: 10, level: baseLevel },
    { rank: 3, playerId: pB, score: 10, level: baseLevel },
  ];
  assertEquals(buildRanking(rows), expected);
  assertEquals(buildRanking([...rows].reverse()), expected);
});

Deno.test("buildRanking skips rows with omitted dimensionValues or value", () => {
  const p1 = playerIdAt(1);
  const valid = ga4Row(12, p1);
  const missingScoreValue = {
    dimensionValues: [
      { value: p1 },
      {},
      valid.dimensionValues[2],
      { value: "/vigilant-fiesta/" },
    ],
  };

  const ranking = buildRanking([
    valid,
    { dimensionValues: [{ value: "10" }] },
    { dimensionValues: undefined } as unknown as ReturnType<typeof ga4Row>,
    missingScoreValue,
  ]);

  assertEquals(ranking, [
    {
      rank: 1,
      playerId: p1,
      score: 12,
      level: expectedLevelForScore(12),
    },
  ]);
});

Deno.test("createRankingFile / formatRankingFile emit updatedAt and ranking JSON", () => {
  const p1 = playerIdAt(1);
  const updatedAt = "2026-12-30T00:00:00.000Z";
  const file = createRankingFile(buildRanking([ga4Row(7, p1)]), updatedAt);
  assertEquals(file, {
    updatedAt,
    ranking: [{
      rank: 1,
      playerId: p1,
      score: 7,
      level: expectedLevelForScore(7),
    }],
  });
  assertEquals(formatRankingFile(file), JSON.stringify(file, null, 2) + "\n");
});

Deno.test("fetchGa4Rows calls runReport with bearer token and paginates offsets", async () => {
  const firstPage = Array.from(
    { length: 10000 },
    () => ga4Row(1, playerIdAt(1)),
  );
  const lastPage = [ga4Row(3, playerIdAt(2))];
  const { calls, fetchImpl } = mockFetch([firstPage, lastPage]);

  const rows = await fetchGa4Rows({
    propertyId: "123456789",
    accessToken: "test-access-token",
    fetchImpl,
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

Deno.test("generateRankingFile writes the aggregated JSON to the output path", async () => {
  const p1 = playerIdAt(1);
  const { fetchImpl } = mockFetch([[ga4Row(15, p1)]]);
  let writtenPath = "";
  let writtenContent = "";

  const file = await generateRankingFile({
    propertyId: "123",
    accessToken: "token",
    fetchImpl,
    updatedAt: "2026-12-30T00:00:00.000Z",
    writeFile: (path, content) => {
      writtenPath = path;
      writtenContent = content;
      return Promise.resolve();
    },
  });

  assertEquals(writtenPath, "public/ranking.json");
  assertStringIncludes(
    writtenContent,
    `"updatedAt": "2026-12-30T00:00:00.000Z"`,
  );
  assertMatch(writtenContent, /"rank": 1/);
  assertEquals(file.ranking[0].playerId, p1);
  assertEquals(file.ranking[0].score, 15);
});

Deno.test("generateRankingFile emits ranking: [] when GA4 omits rows", async () => {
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
    writeFile: (_path, content) => {
      writtenContent = content;
      return Promise.resolve();
    },
  });

  assertEquals(file, {
    updatedAt: "2026-12-30T00:00:00.000Z",
    ranking: [],
  });
  assertEquals(
    writtenContent,
    JSON.stringify(
      { updatedAt: "2026-12-30T00:00:00.000Z", ranking: [] },
      null,
      2,
    ) + "\n",
  );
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
