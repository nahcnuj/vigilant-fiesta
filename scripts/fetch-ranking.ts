/**
 * Aggregate legitimate `game_over` events from GA4 Data API into
 * `public/ranking.json` for deployment to GitHub Pages.
 *
 * Authentication is supplied by google-github-actions/auth as a short-lived
 * `GA4_ACCESS_TOKEN` (WIF, read-only analytics scope), together with
 * `GA4_PROPERTY_ID`. Only standard `fetch` is used; no Google Cloud SDKs.
 */

import { validateGameOverEvent } from "../src/play-record.ts";

// Split host name to avoid automatic URL rewriting in issue/tool text.
export const GA4_API_HOST = "analyticsdata." + "googleapis.com";
export const REPORT_START_DATE = "30daysAgo";
export const REPORT_END_DATE = "today";
export const REPORT_PAGE_PATH_PREFIX = "/vigilant-fiesta";
export const REPORT_PAGE_LIMIT = 10_000;
/** GA4 Data API maximum offset/limit for runReport. */
export const MAX_REPORT_ROWS = 250_000;
export const RANKING_SIZE = 50;
export const DEFAULT_OUTPUT_PATH = "public/ranking.json";

export interface Ga4DimensionValue {
  /** Omitted by proto3 JSON when the dimension value is an empty string. */
  value?: string;
}

export interface Ga4Row {
  dimensionValues: Ga4DimensionValue[];
}

export interface Ga4RunReportResponse {
  rows?: Ga4Row[];
  rowCount?: number;
}

export interface DimensionFilterExpression {
  filter: {
    fieldName: string;
    stringFilter: { matchType: string; value: string };
  };
}

export interface RunReportRequest {
  dateRanges: { startDate: string; endDate: string }[];
  dimensions: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter: { andGroup: { expressions: DimensionFilterExpression[] } };
  limit: number;
  offset: number;
}

export interface RankingEntry {
  rank: number;
  playerId: string;
  score: number;
  level: number;
}

export interface RankingFile {
  updatedAt: string;
  ranking: RankingEntry[];
}

export interface FetchGa4RowsOptions {
  propertyId: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
  apiHost?: string;
}

export interface GenerateRankingOptions extends FetchGa4RowsOptions {
  outputPath?: string;
  updatedAt?: string;
  rankingSize?: number;
  writeFile?: (path: string, content: string) => Promise<void>;
}

/** Build the GA4 runReport request body (event-scoped custom dimensions). */
export function buildRunReportRequest(offset = 0): RunReportRequest {
  return {
    dateRanges: [{ startDate: REPORT_START_DATE, endDate: REPORT_END_DATE }],
    dimensions: [
      { name: "customEvent:player_id" },
      { name: "customEvent:score" },
      { name: "customEvent:play_log" },
      { name: "pagePath" },
    ],
    metrics: [{ name: "eventCount" }],
    dimensionFilter: {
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
                value: REPORT_PAGE_PATH_PREFIX,
              },
            },
          },
        ],
      },
    },
    limit: REPORT_PAGE_LIMIT,
    offset,
  };
}

/**
 * Extract the best valid score per player and return the top entries.
 * Invalid or tampered rows are dropped via `validateGameOverEvent`.
 */
export function buildRanking(
  rows: readonly Ga4Row[],
  maxEntries = RANKING_SIZE,
): RankingEntry[] {
  const bestByPlayer = new Map<
    string,
    { playerId: string; score: number; level: number }
  >();

  for (const row of rows) {
    const [playerId, scoreStr, playLog] = (row?.dimensionValues ?? []).map(
      (v) => v?.value ?? "",
    );
    const result = validateGameOverEvent({
      player_id: playerId,
      score: scoreStr,
      play_log: playLog,
    });
    if (!result.valid) continue;

    const { record } = result;
    const prev = bestByPlayer.get(record.playerId);
    if (
      !prev ||
      record.score > prev.score ||
      (record.score === prev.score && record.level > prev.level)
    ) {
      bestByPlayer.set(record.playerId, {
        playerId: record.playerId,
        score: record.score,
        level: record.level,
      });
    }
  }

  return [...bestByPlayer.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.level - a.level ||
        // Code-unit comparison keeps tie order independent of ICU locale.
        (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
    )
    .slice(0, maxEntries)
    .map((entry, idx) => ({ rank: idx + 1, ...entry }));
}

/** Create the JSON payload written to `public/ranking.json`. */
export function createRankingFile(
  ranking: readonly RankingEntry[],
  updatedAt: string = new Date().toISOString(),
): RankingFile {
  return { updatedAt, ranking: [...ranking] };
}

/** Serialize a ranking file with a trailing newline. */
export function formatRankingFile(file: RankingFile): string {
  return JSON.stringify(file, null, 2) + "\n";
}

/** Fetch all `game_over` rows from GA4 Data API, following offset pagination. */
export async function fetchGa4Rows(
  options: FetchGa4RowsOptions,
): Promise<Ga4Row[]> {
  const {
    propertyId,
    accessToken,
    fetchImpl = fetch,
    apiHost = GA4_API_HOST,
  } = options;
  const endpoint = `https://${apiHost}/v1beta/properties/${
    encodeURIComponent(propertyId)
  }:runReport`;
  const rows: Ga4Row[] = [];
  let offset = 0;

  while (offset < MAX_REPORT_ROWS) {
    const body = buildRunReportRequest(offset);
    body.limit = Math.min(body.limit, MAX_REPORT_ROWS - offset);
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`GA4 Data API error: ${res.status} ${await res.text()}`);
    }
    const data = (await res.json()) as Ga4RunReportResponse | null;
    const page = Array.isArray(data?.rows) ? data.rows : [];
    rows.push(...page);
    if (page.length < body.limit) break;
    offset += page.length;
  }

  return rows;
}

/** Fetch, aggregate and write `public/ranking.json`; returns the generated payload. */
export async function generateRankingFile(
  options: GenerateRankingOptions,
): Promise<RankingFile> {
  const {
    outputPath = DEFAULT_OUTPUT_PATH,
    updatedAt,
    rankingSize = RANKING_SIZE,
    writeFile = Deno.writeTextFile,
    ...fetchOptions
  } = options;
  const rows = await fetchGa4Rows(fetchOptions);
  const file = createRankingFile(buildRanking(rows, rankingSize), updatedAt);
  await writeFile(outputPath, formatRankingFile(file));
  return file;
}

if (import.meta.main) {
  const propertyId = Deno.env.get("GA4_PROPERTY_ID");
  const accessToken = Deno.env.get("GA4_ACCESS_TOKEN");

  if (!propertyId || !accessToken) {
    console.error("GA4_PROPERTY_ID or GA4_ACCESS_TOKEN is missing.");
    Deno.exit(1);
  }

  const file = await generateRankingFile({ propertyId, accessToken });
  console.log(`Generated ranking.json with ${file.ranking.length} entries.`);
}
