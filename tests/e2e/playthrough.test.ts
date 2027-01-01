// deno-lint-ignore-file

// Lazy-load Playwright and child_process only when sys permission is granted.
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");

  async function assertTitleHasScore(
    page: any,
    expectScore: boolean,
  ): Promise<void> {
    const title = await page.title();
    const has = title.includes("Score");
    if (has !== expectScore) {
      throw new Error(
        `document.title Score expected ${expectScore}, got: ${title}`,
      );
    }
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  function isBenignAdNoise(msg: string): boolean {
    return /adsbygoogle|googlesyndication|pagead2|adservice|googleads|ERR_BLOCKED|Failed to load resource/i
      .test(msg);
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

  function chromiumLaunchOptions(): {
    headless: boolean;
    args: string[];
    executablePath?: string;
  } {
    const args = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"];
    const fromEnv = Deno.env.get("CHROME_PATH") ||
      Deno.env.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH");
    if (fromEnv) return { headless: true, args, executablePath: fromEnv };
    return { headless: true, args };
  }

  function attachErrorCollectors(page: any): string[] {
    const errors: string[] = [];
    page.on("pageerror", (e: unknown) => {
      const s = String(e);
      if (!isBenignAdNoise(s)) errors.push(s);
    });
    page.on("console", (msg: any) => {
      if (msg.type() !== "error") return;
      const s = msg.text();
      if (!isBenignAdNoise(s)) errors.push(`console: ${s}`);
    });
    return errors;
  }

  async function pressKey(page: any, key: string): Promise<void> {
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

  async function hardDropKeyboard(page: any): Promise<void> {
    await pressKey(page, "ArrowUp");
  }

  async function swipeTouch(page: any, dx: number, dy: number): Promise<void> {
    const box = await page.locator("#game-container").boundingBox();
    if (!box) throw new Error("#game-container has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.evaluate(
      ({ x, y, dx, dy }: { x: number; y: number; dx: number; dy: number }) => {
        const el = document.getElementById("game-container");
        if (!el) return;
        el.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            pointerType: "touch",
            button: 0,
            pointerId: 1,
          }),
        );
        el.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            cancelable: true,
            clientX: x + dx,
            clientY: y + dy,
            pointerType: "touch",
            button: 0,
            pointerId: 1,
          }),
        );
      },
      { x, y, dx, dy },
    );
  }

  async function hardDropTouch(page: any): Promise<void> {
    await swipeTouch(page, 0, -100);
  }

  async function completeGuideKeyboard(page: any): Promise<void> {
    if (!(await page.locator("#guide-overlay:not([hidden])").count())) return;
    await pressKey(page, "ArrowRight");
    await pressKey(page, "ArrowLeft");
    await pressKey(page, "ArrowDown");
    await pressKey(page, "ArrowUp");
    await page.locator("#guide-overlay").waitFor({
      state: "hidden",
      timeout: 5_000,
    });
  }

  async function completeGuideTouch(page: any): Promise<void> {
    if (!(await page.locator("#guide-overlay:not([hidden])").count())) return;
    await swipeTouch(page, 60, 0);
    await swipeTouch(page, -60, 0);
    await swipeTouch(page, 0, 0);
    await swipeTouch(page, 0, -100);
    await page.locator("#guide-overlay").waitFor({
      state: "hidden",
      timeout: 5_000,
    });
  }

  async function dismissConsentPopup(page: any): Promise<void> {
    if (!(await page.locator("#consent-popup").isVisible())) return;
    await page.locator("#consent-decline").click({ timeout: 10_000 });
    await page.locator("#consent-popup").waitFor({
      state: "hidden",
      timeout: 10_000,
    });
  }

  async function runPlaythrough(
    page: any,
    hardDrop: (page: any) => Promise<void>,
    completeGuide: (page: any) => Promise<void>,
    errors: string[],
  ): Promise<void> {
    await assertTitleHasScore(page, false);
    await dismissConsentPopup(page);
    await page.locator("#btn-start").click({ timeout: 15_000 });
    await page.waitForSelector("#screen-playing:not([hidden])", {
      timeout: 15_000,
    });
    await page.waitForSelector("#game-container canvas", { timeout: 30_000 });
    await assertTitleHasScore(page, false);
    await completeGuide(page);
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await page.locator("#result-overlay:not([hidden])").count()) break;
      await hardDrop(page);
      await sleep(50);
    }
    if (!(await page.locator("#result-overlay:not([hidden])").count())) {
      throw new Error(
        `result overlay not shown; ${errors.join("; ") || "(no page errors)"}`,
      );
    }
    // On narrow screens the result card shows the high-resolution final board
    // snapshot instead of the duplicate live canvas beside it.
    const narrow = await page.evaluate(() => window.innerWidth < 760);
    if (narrow) {
      await page.waitForSelector("#result-board", {
        state: "visible",
        timeout: 5_000,
      });
      const snapshotReady = await page.evaluate(() => {
        const img = document.getElementById("result-board") as
          | HTMLImageElement
          | null;
        return !!img && img.naturalWidth > 0 && img.naturalHeight > 0;
      });
      if (!snapshotReady) {
        throw new Error("final board snapshot not rendered on mobile");
      }
    } else {
      await page.waitForSelector("#game-container canvas", { timeout: 5_000 });
    }
    await assertTitleHasScore(page, true);
    if (await page.locator("#screen-playing[hidden]").count()) {
      throw new Error("playing screen should stay visible on game over");
    }
    await assertTitleHasScore(page, true);
    const resultText = await page.locator("#result-score").innerText();
    if (!/^Score:\s*\d+/.test(resultText)) {
      throw new Error(`unexpected result score text: ${resultText}`);
    }
    if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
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
      case "svg":
        return "image/svg+xml";
      case "ico":
        return "image/x-icon";
      case "webmanifest":
        return "application/manifest+json";
      case "woff2":
        return "font/woff2";
      default:
        return "application/octet-stream";
    }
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
        if (pathname.endsWith("/")) pathname += "index.html";
        for (const root of roots) {
          try {
            const file = await Deno.open(`${root}${pathname}`, { read: true });
            return new Response(file.readable, {
              headers: { "content-type": contentType(pathname) },
            });
          } catch {
            // try next root
          }
        }
        return new Response("Not found", { status: 404 });
      },
    );
    let browser: any | undefined;
    try {
      await waitForServer(`${ORIGIN}/index.html`);
      browser = await chromium.launch(chromiumLaunchOptions());
      await fn(ORIGIN, browser);
    } finally {
      if (browser) await browser.close();
      await server.shutdown();
    }
  }

  Deno.test({
    name: "keyboard: start → hard drop → result",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4173, async (ORIGIN, browser) => {
        const page = await browser.newPage();
        const errors = attachErrorCollectors(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await runPlaythrough(
          page,
          hardDropKeyboard,
          completeGuideKeyboard,
          errors,
        );
        await page.waitForFunction(
          () => {
            const b = document.getElementById("btn-retry");
            return b instanceof HTMLButtonElement && !b.disabled;
          },
          undefined,
          { timeout: 5_000 },
        );
        await page.locator("#btn-retry").click({ timeout: 15_000 });
        await page.waitForSelector("#screen-playing:not([hidden])", {
          timeout: 15_000,
        });
        await assertTitleHasScore(page, false);
      });
    },
  });

  Deno.test({
    name: "touch: start → swipe up → result (mobile)",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4174, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          hasTouch: true,
          isMobile: true,
          viewport: { width: 390, height: 844 },
        });
        const page = await context.newPage();
        const errors = attachErrorCollectors(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await runPlaythrough(page, hardDropTouch, completeGuideTouch, errors);
        await context.close();
      });
    },
  });

  Deno.test({
    name: "clear effects: formula clear pops score and animates canvas",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4176, async (ORIGIN, browser) => {
        const page = await browser.newPage();
        const errors = attachErrorCollectors(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await dismissConsentPopup(page);
        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#game-container canvas", {
          timeout: 30_000,
        });
        await completeGuideKeyboard(page);

        // ?e2e=1 uses a deterministic RNG (pairs of "+" and "5"):
        // place [5, +] and then [5] next to it to clear "5 + 5 = 10".
        await pressKey(page, "ArrowDown");
        for (let i = 0; i < 3; i++) await pressKey(page, "ArrowLeft");
        await pressKey(page, "ArrowUp");
        await pressKey(page, "ArrowDown");
        await pressKey(page, "ArrowLeft");
        await pressKey(page, "ArrowUp");

        const score = await page.locator("#score").textContent();
        if (score !== "Score: 10") {
          throw new Error(`expected cleared score 10, got: ${score}`);
        }
        if (!(await page.locator("#score.score-pop").count())) {
          throw new Error("score HUD pop animation was not triggered");
        }
        const frame = () =>
          page.evaluate(() =>
            (document.querySelector("#game-container canvas") as HTMLCanvasElement)
              .toDataURL()
          );
        const before = await frame();
        await sleep(120);
        const during = await frame();
        await sleep(1000);
        const after = await frame();
        if (before === during || during === after) {
          throw new Error("clear effects did not animate on the canvas");
        }
        if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
      });
    },
  });

  /*Deno.test({
    name: "pwa: start → hard drop → result",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4175, async (ORIGIN, browser) => {
        const page = await browser.newPage();
        const errors = attachErrorCollectors(page);
        await page.goto(`${ORIGIN}/index.html?f=pwa`, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await runPlaythrough(page, hardDropKeyboard, completeGuideKeyboard, errors);
      });
    },
  });*/
}
