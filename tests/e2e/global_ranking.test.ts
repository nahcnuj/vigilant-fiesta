// deno-lint-ignore-file

// Behavioral E2E tests for issue #191: the weekly ranking.json must be reflected
// in the game-over ranking, with Anonymous/あなた naming, two-decimal scores and
// no layout shift when closing the ranking ad.
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");
  const {
    formatJstDateTime,
    getWeekWindowContaining,
  } = await import("../../scripts/fetch-ranking.ts");
  const { generateUuidV7 } = await import("../../src/play-record.ts");

  function sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  function contentType(path: string): string {
    const ext = path.split(".").pop()?.toLowerCase();
    switch (ext) {
      case "html":
        return "text/html; charset=utf-8";
      case "js":
        return "text/javascript; charset=utf-8";
      case "css":
        return "text/css; charset=utf-8";
      case "json":
        return "application/json; charset=utf-8";
      case "png":
        return "image/png";
      case "ico":
        return "image/x-icon";
      case "webmanifest":
        return "application/manifest+json";
      default:
        return "application/octet-stream";
    }
  }

  async function waitForServer(url: string, attempts = 100): Promise<void> {
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(url);
        await res.arrayBuffer();
        if (res.ok) return;
      } catch {}
      await sleep(200);
    }
    throw new Error(`server not ready: ${url}`);
  }

  const SELF_ID = generateUuidV7(Date.UTC(2026, 0, 1));

  function rankingJson(): string {
    const week = getWeekWindowContaining(new Date());
    const playedAt = formatJstDateTime(new Date());
    return JSON.stringify({
      updatedAt: new Date().toISOString(),
      timezone: "Asia/Tokyo",
      weeks: [
        {
          start: week.start,
          end: week.end,
          ranking: [
            {
              rank: 1,
              playerId: generateUuidV7(Date.UTC(2026, 0, 2)),
              score: 100,
              level: 3,
              playedAt,
            },
            { rank: 2, playerId: SELF_ID, score: 50.5, level: 2, playedAt },
            {
              rank: 3,
              playerId: generateUuidV7(Date.UTC(2026, 0, 3)),
              score: 40.25,
              level: 1,
              playedAt,
            },
            {
              rank: 4,
              playerId: generateUuidV7(Date.UTC(2026, 0, 4)),
              score: 30,
              level: 1,
              playedAt,
            },
            {
              rank: 5,
              playerId: generateUuidV7(Date.UTC(2026, 0, 5)),
              score: 20,
              level: 1,
              playedAt,
            },
            {
              rank: 6,
              playerId: generateUuidV7(Date.UTC(2026, 0, 6)),
              score: 10,
              level: 0,
              playedAt,
            },
          ],
        },
      ],
    });
  }

  async function withServer(
    port: number,
    fn: (origin: string, browser: any) => Promise<void>,
  ): Promise<void> {
    const ORIGIN = `http://127.0.0.1:${port}`;
    const roots = [Deno.cwd(), `${Deno.cwd()}/public`];
    const server = Deno.serve(
      { port, hostname: "127.0.0.1", onListen() {} },
      async (req: Request) => {
        const url = new URL(req.url);
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === "/ranking.json") {
          return new Response(rankingJson(), {
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
        if (pathname.endsWith("/")) pathname += "index.html";
        for (const root of roots) {
          try {
            const file = await Deno.open(`${root}${pathname}`, { read: true });
            return new Response(file.readable, {
              headers: { "content-type": contentType(pathname) },
            });
          } catch {}
        }
        return new Response("Not found", { status: 404 });
      },
    );
    let browser: any | undefined;
    try {
      await waitForServer(`${ORIGIN}/index.html`);
      browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      });
      await fn(ORIGIN, browser);
    } finally {
      if (browser) await browser.close();
      await server.shutdown();
    }
  }

  async function reachGameOver(page: any): Promise<void> {
    if (await page.locator("#consent-popup").isVisible()) {
      await page.locator("#consent-decline").click({ timeout: 10_000 });
      await page.locator("#consent-popup").waitFor({
        state: "hidden",
        timeout: 10_000,
      });
    }
    await page.locator("#btn-start").click({ timeout: 15_000 });
    await page.waitForSelector("#game-container canvas", { timeout: 30_000 });
    if (await page.locator("#guide-overlay:not([hidden])").count()) {
      for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
        await page.evaluate((key: string) => {
          globalThis.dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              code: key,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, key);
      }
      await page.locator("#guide-overlay").waitFor({
        state: "hidden",
        timeout: 5_000,
      });
    }
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await page.locator("#result-overlay:not([hidden])").count()) return;
      await page.evaluate(() => {
        globalThis.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowUp",
            code: "ArrowUp",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await sleep(50);
    }
    throw new Error("result overlay not shown");
  }

  async function assertRanking(
    origin: string,
    browser: any,
    storedIdentity: string,
    expectedSelfName: string,
    port: number,
  ): Promise<void> {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await context.addInitScript((value: string) => {
      localStorage.setItem("ochimono:player-id", value);
    }, storedIdentity);
    const page = await context.newPage();
    await page.goto(`${origin}/index.html?e2e=1`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await reachGameOver(page);

    const state = await page.evaluate(() => {
      const rows = (id: string) =>
        Array.from(document.querySelectorAll(`#${id} li.highscore-item`)).map(
          (li) => ({
            rank: li.querySelector(".highscore-rank")?.textContent,
            name: li.querySelector(".highscore-name")?.textContent,
            score: li.querySelector(".highscore-score")?.textContent,
            self: li.classList.contains("is-self"),
            anonymous: li.classList.contains("is-anonymous"),
            nameOpacity:
              getComputedStyle(li.querySelector(".highscore-name")!).opacity,
          }),
        );
      const board = document.querySelector(".ranking-board")!;
      const selfItems = Array.from(
        document.querySelectorAll("#highscore-self li.highscore-item"),
      ).map((li) => ({
        rank: li.querySelector(".highscore-rank")?.textContent,
        name: li.querySelector(".highscore-name")?.textContent,
        score: li.querySelector(".highscore-score")?.textContent,
        self: li.classList.contains("is-self"),
        anonymous: li.classList.contains("is-anonymous"),
        nameOpacity:
          getComputedStyle(li.querySelector(".highscore-name")!).opacity,
        hidden: (li as HTMLElement).hidden,
        display: getComputedStyle(li).display,
      }));
      const heading = document.querySelector(
        "#highscore-self li.highscore-self-heading",
      ) as HTMLElement | null;
      return {
        top: rows("highscore-list"),
        self: selfItems,
        heading: heading
          ? {
            text: heading.textContent,
            visibility: getComputedStyle(heading).visibility,
          }
          : null,
        boardTop: board.getBoundingClientRect().top,
        boardHeight: board.getBoundingClientRect().height,
        season: document.getElementById("ranking-season")?.textContent,
      };
    });

    if (
      state.top.map((r: any) => r.score).join(",") !==
        "100.00,50.50,40.25,30.00,20.00"
    ) {
      throw new Error(`unexpected top-5 scores: ${JSON.stringify(state.top)}`);
    }
    if (state.top.some((r: any) => r.name?.includes("(あなた)"))) {
      throw new Error("ranking still contains (あなた) suffix");
    }
    if (
      state.top.filter((r: any) => !r.self).some((r: any) =>
        r.name !== "Anonymous" || !r.anonymous || Number(r.nameOpacity) >= 0.9
      )
    ) {
      throw new Error(
        `other players must be dimmed Anonymous: ${JSON.stringify(state.top)}`,
      );
    }
    if (state.top[1].name !== expectedSelfName || !state.top[1].self) {
      throw new Error(
        `self row must be highlighted with ${expectedSelfName}: ${
          JSON.stringify(state.top[1])
        }`,
      );
    }
    // Issue #193: ranks 6+ are shown in the scrollable section (no duplicates with top 5).
    // Issue #203: when the self row is in top 5, a pinned copy is shown in the
    // 6th+ section while the ad overlay covers the top list, so the player can
    // still see their own rank. The pinned copy must be visible while the ad is shown.
    const selfPinned = state.self.filter((r: any) => r.self);
    const restRows = state.self.filter((r: any) => !r.self);
    if (
      selfPinned.length !== 1 || selfPinned[0].rank !== "2." ||
      selfPinned[0].name !== expectedSelfName || selfPinned[0].hidden ||
      selfPinned[0].display === "none" ||
      restRows.length !== 1 || restRows[0].rank !== "6." ||
      restRows[0].name !== "Anonymous" || restRows[0].self
    ) {
      throw new Error(`unexpected 6th+ section: ${JSON.stringify(state.self)}`);
    }
    if (!state.season?.startsWith("シーズン:")) {
      throw new Error(`missing season label: ${state.season}`);
    }

    await page.locator("#ranking-ad-close").click({ timeout: 5_000 });
    await page.locator("#ranking-ad-overlay").waitFor({
      state: "hidden",
      timeout: 5_000,
    });
    const after = await page.evaluate(() => {
      const board = document.querySelector(".ranking-board")!;
      const selfRows = Array.from(
        document.querySelectorAll("#highscore-self li.highscore-item"),
      ).map((li) => ({
        self: li.classList.contains("is-self"),
        hidden: (li as HTMLElement).hidden,
        display: getComputedStyle(li).display,
      }));
      const heading = document.querySelector(
        "#highscore-self li.highscore-self-heading",
      ) as HTMLElement | null;
      return {
        boardTop: board.getBoundingClientRect().top,
        boardHeight: board.getBoundingClientRect().height,
        rows: document.querySelectorAll("#highscore-list li.highscore-item")
          .length,
        selfRows,
        heading: heading
          ? {
            text: heading.textContent,
            visibility: getComputedStyle(heading).visibility,
          }
          : null,
      };
    });
    // After closing the ad the top list is visible again; the pinned self copy
    // must be hidden to avoid duplicate display (the self row remains in top 5).
    const afterPinned = after.selfRows.filter((r: any) => r.self);
    if (
      Math.abs(after.boardTop - state.boardTop) > 1 ||
      Math.abs(after.boardHeight - state.boardHeight) > 1 || after.rows !== 5
    ) {
      throw new Error(
        `closing the ad shifted layout: before=${JSON.stringify(state)} after=${
          JSON.stringify(after)
        }`,
      );
    }
    if (
      afterPinned.length !== 1 || !afterPinned[0].hidden ||
      afterPinned[0].display !== "none"
    ) {
      throw new Error(
        `pinned self row should be hidden after ad close: ${JSON.stringify(after.selfRows)}`,
      );
    }
    if (
      state.heading?.visibility !== "hidden" ||
      after.heading?.visibility !== "visible"
    ) {
      throw new Error(
        `heading slot should swap with pinned row: before=${
          JSON.stringify(state.heading)
        } after=${JSON.stringify(after.heading)}`,
      );
    }
    await context.close();
  }

  Deno.test({
    name:
      "global ranking: ranking.json scores, あなた for anonymous self, dimmed Anonymous others, two decimals, no ad-close shift",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4191, async (origin: string, browser: any) => {
        await assertRanking(origin, browser, SELF_ID, "あなた", 4191);
      });
    },
  });

  Deno.test({
    name: "global ranking: named self uses own name without (あなた) suffix",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4193, async (origin: string, browser: any) => {
        await assertRanking(
          origin,
          browser,
          `${SELF_ID}\u0000Alice`,
          "Alice",
          4193,
        );
      });
    },
  });
}
