/**
 * Aggregate legitimate `game_over` events from GA4 Data API into
 * `public/ranking.json` for deployment to GitHub Pages.
 *
 * Authentication is supplied by google-github-actions/auth as a short-lived
 * `GA4_ACCESS_TOKEN` (WIF, read-only analytics scope), together with
 * `GA4_PROPERTY_ID`. Only standard `fetch` is used; no Google Cloud SDKs.
 */

import { decodePlayLog, validateGameOverEvent } from "../src/play-record.ts";

// Split host name to avoid automatic URL rewriting in issue/tool text.
export const GA4_API_HOST = "analyticsdata." + "googleapis.com";
/** Timezone used for Sunday-start week boundaries and displayed start/end. */
export const REPORT_TIMEZONE = "Asia/Tokyo";
/** Sunday-start week (0 = Sunday). */
export const WEEK_START_DAY = 0;
/** Number of recent weeks to include, with the current week first. */
export const WEEK_COUNT = 4;
export const REPORT_PAGE_PATH_PREFIX = "/vigilant-fiesta";
export const REPORT_PAGE_LIMIT = 10_000;
/** GA4 Data API maximum offset/limit for runReport. */
export const MAX_REPORT_ROWS = 250_000;
export const RANKING_SIZE = 50;
export const DEFAULT_OUTPUT_PATH = "public/ranking.json";

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Ga4DimensionValue {
  /** Omitted by proto3 JSON when the dimension value is an empty string. */
  value?: string;
}

interface Ga4Row {
  dimensionValues: Ga4DimensionValue[];
}

interface Ga4RunReportResponse {
  rows?: Ga4Row[];
  rowCount?: number;
}

interface DimensionFilterExpression {
  filter: {
    fieldName: string;
    stringFilter: { matchType: string; value: string };
  };
}

interface DateRange {
  startDate: string;
  endDate: string;
}

interface RunReportRequest {
  dateRanges: DateRange[];
  dimensions: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter: { andGroup: { expressions: DimensionFilterExpression[] } };
  limit: number;
  offset: number;
}

interface WeekWindow {
  /** Inclusive start datetime in JST for display (`YYYY/MM/DD HH:mm:ss`). */
  start: string;
  /** Inclusive end datetime in JST for display (`YYYY/MM/DD HH:mm:ss`). */
  end: string;
  /** Inclusive start date (`YYYY-MM-DD`) for GA4 query / row bucketing. */
  startDate: string;
  /** Inclusive end date (`YYYY-MM-DD`) for GA4 query / row bucketing. */
  endDate: string;
}

interface RankingEntry {
  rank: number;
  playerId: string;
  score: number;
  level: number;
  playedAt: string;
}

interface RankingWeek {
  start: string;
  end: string;
  ranking: RankingEntry[];
}

interface RankingFile {
  updatedAt: string;
  timezone: string;
  weeks: RankingWeek[];
}

interface FetchGa4RowsOptions {
  propertyId: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
  apiHost?: string;
  dateRange?: DateRange;
}

interface GenerateRankingOptions extends FetchGa4RowsOptions {
  outputPath?: string;
  updatedAt?: string;
  rankingSize?: number;
  writeFile?: (path: string, content: string) => Promise<void>;
  now?: Date;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function jstDateParts(date: Date) {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth(),
    day: jst.getUTCDate(),
    hour: jst.getUTCHours(),
    minute: jst.getUTCMinutes(),
    second: jst.getUTCSeconds(),
    dayOfWeek: jst.getUTCDay(),
  };
}

function startOfJstDay(date: Date): Date {
  const { year, month, day } = jstDateParts(date);
  return new Date(Date.UTC(year, month, day) - JST_OFFSET_MS);
}

function sundayStartJst(now: Date): Date {
  const startOfDay = startOfJstDay(now);
  const diff = (jstDateParts(startOfDay).dayOfWeek - WEEK_START_DAY + 7) % 7;
  return new Date(startOfDay.getTime() - diff * DAY_MS);
}

function formatJstDateTime(date: Date): string {
  const { year, month, day, hour, minute, second } = jstDateParts(date);
  return `${year}/${pad2(month + 1)}/${pad2(day)} ${pad2(hour)}:${
    pad2(minute)
  }:${pad2(second)}`;
}

function formatGa4Date(date: Date): string {
  const { year, month, day } = jstDateParts(date);
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function weekWindowFromStart(start: Date): WeekWindow {
  const end = new Date(start.getTime() + 7 * DAY_MS - 1000);
  return {
    start: formatJstDateTime(start),
    end: formatJstDateTime(end),
    startDate: formatGa4Date(start),
    endDate: formatGa4Date(end),
  };
}

/** Sunday-start week window in JST containing `now`. */
export function getWeekWindowContaining(now: Date): WeekWindow {
  return weekWindowFromStart(sundayStartJst(now));
}

/** Last `count` Sunday-start JST weeks, newest first, including current week. */
export function getRecentWeekWindows(
  now: Date = new Date(),
  count = WEEK_COUNT,
): WeekWindow[] {
  const currentStart = sundayStartJst(now);
  return Array.from(
    { length: count },
    (_, i) =>
      weekWindowFromStart(new Date(currentStart.getTime() - i * 7 * DAY_MS)),
  );
}

/**
 * Overall GA4 query range for the given windows, capped at today so future
 * dates in the current week's display window are never requested.
 */
export function defaultDateRange(now: Date = new Date()): DateRange {
  const windows = getRecentWeekWindows(now, WEEK_COUNT);
  let startDate = windows[0].startDate;
  const endDate = formatGa4Date(now);
  for (const window of windows) {
    if (window.startDate < startDate) startDate = window.startDate;
  }
  return { startDate, endDate };
}

/** Build the GA4 runReport request body (event-scoped custom dimensions). */
export function buildRunReportRequest(
  offset = 0,
  dateRange: DateRange = defaultDateRange(),
): RunReportRequest {
  return {
    dateRanges: [dateRange],
    dimensions: [
      { name: "customEvent:player_id" },
      { name: "customEvent:score" },
      { name: "customEvent:play_log" },
      { name: "pagePath" },
      { name: "date" },
      { name: "dateHourMinute" },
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
 * Tie-break: score desc, playedAt asc (older first, same score), level desc, playerId asc.
 */
export function buildRanking(
  rows: readonly Ga4Row[],
  maxEntries = RANKING_SIZE,
): RankingEntry[] {
  const bestByPlayer = new Map<
    string,
    { playerId: string; score: number; level: number; playedAt: string }
  >();

  for (const row of rows) {
    const dims = (row?.dimensionValues ?? []).map((v) => v?.value ?? "");
    const [playerId, scoreStr, playLog] = dims;
    const result = validateGameOverEvent({
      player_id: playerId,
      score: scoreStr,
      play_log: playLog,
    });
    if (!result.valid) continue;

    const { record } = result;
    const playedAt = record.startedAtMs === undefined
      ? formatGa4DateHourMinute(dims[5] ?? "") ?? ""
      : formatJstDateTime(new Date(record.startedAtMs));
    const prev = bestByPlayer.get(record.playerId);
    const isBetter = !prev ||
      record.score > prev.score ||
      (record.score === prev.score && (
        (playedAt !== "" &&
          (prev.playedAt === "" || playedAt < prev.playedAt)) ||
        (playedAt === prev.playedAt && record.level > prev.level)
      ));
    if (isBetter) {
      bestByPlayer.set(record.playerId, {
        playerId: record.playerId,
        score: record.score,
        level: record.level,
        playedAt,
      });
    }
  }

  return [...bestByPlayer.values()]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Same score: older play first (issue requirement).
      if (a.playedAt !== b.playedAt) {
        if (a.playedAt === "") return 1;
        if (b.playedAt === "") return -1;
        return a.playedAt < b.playedAt ? -1 : 1;
      }
      if (b.level !== a.level) return b.level - a.level;
      // Code-unit comparison keeps tie order independent of ICU locale.
      return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
    })
    .slice(0, maxEntries)
    .map((entry, idx) => ({ rank: idx + 1, ...entry }));
}

function ga4DateToYmd(value: string): string | null {
  // GA4 returns date as YYYYMMDD.
  if (!/^\d{8}$/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function formatGa4DateHourMinute(value: string): string | null {
  // GA4 returns dateHourMinute as YYYYMMDDHHmm (minute precision).
  if (!/^\d{12}$/.test(value)) return null;
  const y = value.slice(0, 4);
  const mo = value.slice(4, 6);
  const d = value.slice(6, 8);
  const h = value.slice(8, 10);
  const mi = value.slice(10, 12);
  return `${y}/${mo}/${d} ${h}:${mi}:00`;
}

function rowPlayStartDate(row: Ga4Row): string | null {
  // Prefer the play start time embedded in the checksummed play_log (v2+),
  // so a play crossing a week boundary is counted in the week it started.
  // Legacy v1 rows without a start time fall back to the GA4 event date.
  const decoded = decodePlayLog(row?.dimensionValues?.[2]?.value ?? "");
  if (decoded?.startedAtMs !== undefined) {
    return formatGa4Date(new Date(decoded.startedAtMs));
  }
  return ga4DateToYmd(row?.dimensionValues?.[4]?.value ?? "");
}

function rowInWindow(row: Ga4Row, window: WeekWindow): boolean {
  const date = rowPlayStartDate(row);
  return date !== null && date >= window.startDate && date <= window.endDate;
}

/** Aggregate each week's best valid scores independently. */
export function buildWeeklyRankings(
  rows: readonly Ga4Row[],
  windows: readonly WeekWindow[],
  maxEntries = RANKING_SIZE,
): RankingWeek[] {
  return windows.map((window) => ({
    start: window.start,
    end: window.end,
    ranking: buildRanking(
      rows.filter((row) => rowInWindow(row, window)),
      maxEntries,
    ),
  }));
}

/** Create the JSON payload written to `public/ranking.json`. */
export function createRankingFile(
  weeks: readonly RankingWeek[],
  updatedAt: string = new Date().toISOString(),
): RankingFile {
  return {
    updatedAt,
    timezone: REPORT_TIMEZONE,
    weeks: [...weeks],
  };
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
    dateRange,
  } = options;
  const endpoint = `https://${apiHost}/v1beta/properties/${
    encodeURIComponent(propertyId)
  }:runReport`;
  const rows: Ga4Row[] = [];
  let offset = 0;

  while (offset < MAX_REPORT_ROWS) {
    const body = buildRunReportRequest(offset, dateRange);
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
    now = new Date(),
    ...fetchOptions
  } = options;
  const windows = getRecentWeekWindows(now, WEEK_COUNT);
  const rows = await fetchGa4Rows({
    ...fetchOptions,
    dateRange: defaultDateRange(now),
  });
  const file = createRankingFile(
    buildWeeklyRankings(rows, windows, rankingSize),
    updatedAt,
  );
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
  const total = file.weeks.reduce((sum, week) => sum + week.ranking.length, 0);
  console.log(
    `Generated ranking.json with ${file.weeks.length} weeks (${total} entries).`,
  );
}
