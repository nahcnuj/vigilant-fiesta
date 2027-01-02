// deno-lint-ignore-file

// Behavioral E2E tests for issue #175 and #199: the game-over ranking overlay ad
// must be at least 300x300 CSS px, fully visible (not clipped), and must not
// cover other ads; on PC the result uses the same single-column layout as mobile
// so switching to game over does not cause a horizontal layout shift.
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");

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
          } catch {}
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

  async function dismissConsentPopup(page: any): Promise<void> {
    if (!(await page.locator("#consent-popup").isVisible())) return;
    await page.locator("#consent-decline").click({ timeout: 10_000 });
    await page.locator("#consent-popup").waitFor({
      state: "hidden",
      timeout: 10_000,
    });
  }

  async function reachGameOver(page: any): Promise<void> {
    await dismissConsentPopup(page);
    await page.locator("#btn-start").click({ timeout: 15_000 });
    await page.waitForSelector("#game-container canvas", { timeout: 30_000 });
    if (await page.locator("#guide-overlay:not([hidden])").count()) {
      for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
        await pressKey(page, key);
      }
      await page.locator("#guide-overlay").waitFor({
        state: "hidden",
        timeout: 5_000,
      });
    }
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await page.locator("#result-overlay:not([hidden])").count()) return;
      await pressKey(page, "ArrowUp");
      await sleep(50);
    }
    throw new Error("result overlay not shown");
  }

  function rectsOverlap(
    a: { left: number; right: number; top: number; bottom: number },
    b: { left: number; right: number; top: number; bottom: number },
  ): boolean {
    return a.left < b.right - 1 && a.right > b.left + 1 &&
      a.top < b.bottom - 1 && a.bottom > b.top + 1;
  }

  function contains(
    outer: { left: number; right: number; top: number; bottom: number },
    inner: { left: number; right: number; top: number; bottom: number },
    tolerance = 1,
  ): boolean {
    return inner.left >= outer.left - tolerance &&
      inner.right <= outer.right + tolerance &&
      inner.top >= outer.top - tolerance &&
      inner.bottom <= outer.bottom + tolerance;
  }

  async function assertGameOverLayout(
    page: any,
    label: string,
    options: { allowAdDownscale?: boolean } = {},
  ): Promise<void> {
    await page.locator("#result-overlay:not([hidden])").waitFor({
      state: "visible",
      timeout: 10_000,
    });
    await sleep(200);
    const state = await page.evaluate(() => {
      const ids = [
        "ad-result",
        "ranking-ad-overlay",
        "ranking-ad-close",
        "result-overlay",
        "game-content",
        "game-container",
        "result-board",
        "site-footer",
      ];
      const out: Record<string, any> = { viewportHeight: window.innerHeight };
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!(el instanceof HTMLElement)) return null;
        const r = el.getBoundingClientRect();
        out[id] = {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
          offsetWidth: el.offsetWidth,
          offsetHeight: el.offsetHeight,
          hidden: el.hidden,
        };
      }
      const appEl = document.getElementById("app");
      out.app = appEl ? appEl.getBoundingClientRect().toJSON() : null;
      const playLayout = document.getElementById("play-layout");
      out.playLayout = playLayout
        ? {
          display: getComputedStyle(playLayout).display,
          width: playLayout.getBoundingClientRect().width,
          height: playLayout.getBoundingClientRect().height,
        }
        : null;
      const card = document.querySelector(".result-card");
      const wrap = document.querySelector(".ranking-top-wrap");
      const ins = document.querySelector("#ad-result ins");
      const overlay = document.getElementById("result-overlay");
      const board = document.getElementById("result-board") as
        | HTMLImageElement
        | null;
      out.card = card ? card.getBoundingClientRect().toJSON() : null;
      out.wrap = wrap ? wrap.getBoundingClientRect().toJSON() : null;
      out.ins = ins
        ? {
          offsetWidth: (ins as HTMLElement).offsetWidth,
          offsetHeight: (ins as HTMLElement).offsetHeight,
        }
        : null;
      out.overlayBg = overlay
        ? getComputedStyle(overlay).backgroundColor
        : null;
      out.overlayBlur = overlay
        ? getComputedStyle(overlay).backdropFilter
        : null;
      out.boardSrc = board?.getAttribute("src")?.length ?? 0;
      out.boardNaturalWidth = board?.naturalWidth ?? 0;
      out.boardNaturalHeight = board?.naturalHeight ?? 0;
      // A non-empty data URL is not enough: the upscaled snapshot must actually
      // contain the final board's colored blocks, not a blank cleared canvas.
      out.boardContentPixels = (() => {
        if (!board || !board.complete || board.naturalWidth < 1) return 0;
        const c = document.createElement("canvas");
        c.width = Math.min(board.naturalWidth, 160);
        c.height = Math.min(board.naturalHeight, 200);
        const ctx = c.getContext("2d");
        if (!ctx) return 0;
        ctx.drawImage(board, 0, 0, c.width, c.height);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let count = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          // Blocks are vivid blue/red; board background (#1a222c) and a blank
          // cleared canvas (black) are both near-neutral.
          const saturation = Math.max(r, g, b) - Math.min(r, g, b);
          if (d[i + 3] > 0 && saturation > 40) count++;
        }
        return count;
      })();
      out.overlayScroll = (() => {
        const el = document.getElementById("ranking-ad-overlay");
        return el
          ? {
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          }
          : null;
      })();
      const content = document.getElementById("game-content");
      const transform = content ? getComputedStyle(content).transform : "none";
      out.contentScale = transform && transform !== "none"
        ? Number(transform.match(/matrix\(([^,]+)/)?.[1] ?? 1)
        : 1;
      out.bodyScrollHeight = document.body.scrollHeight;
      out.docScrollWidth = document.documentElement.scrollWidth;
      out.viewportWidth = window.innerWidth;
      return out;
    });
    if (!state) throw new Error(`missing result layout elements on ${label}`);

    if (
      state["ad-result"].offsetWidth < 300 ||
      state["ad-result"].offsetHeight < 300
    ) {
      throw new Error(
        `${label}: ranking ad must be at least 300x300 CSS px, got ` +
          `${state["ad-result"].offsetWidth}x${
            state["ad-result"].offsetHeight
          }`,
      );
    }
    if (state.ins.offsetWidth < 300 || state.ins.offsetHeight < 300) {
      throw new Error(
        `${label}: ad ins container must be at least 300x300 CSS px, got ` +
          `${state.ins.offsetWidth}x${state.ins.offsetHeight}`,
      );
    }
    // The ad must render at full 300x300 CSS px on every screen, not just have
    // a 300x300 layout box that the viewport fitter shrinks below minimum size.
    // Below 320px there is not even room for 300px plus body padding, so a
    // proportional downscale to avoid horizontal overflow is the only option.
    const minRenderedAd = options.allowAdDownscale
      ? 300 * state.contentScale - 1
      : 300;
    if (
      state["ad-result"].width < minRenderedAd ||
      state["ad-result"].height < minRenderedAd
    ) {
      throw new Error(
        `${label}: ranking ad must render at least ${minRenderedAd} CSS px, got ` +
          `${state["ad-result"].width}x${state["ad-result"].height}`,
      );
    }
    // Never shrink below 1 when the viewport is wide enough for the compact
    // result card; on very narrow phones a mild downscale keeps the whole card
    // inside the viewport instead of expanding the layout viewport sideways.
    if (state.contentScale < 1 && state.viewportWidth >= 360) {
      throw new Error(
        `${label}: game over UI must not be downscaled, got scale=${state.contentScale}`,
      );
    }
    if (state.contentScale < 0.8) {
      throw new Error(
        `${label}: game over UI is downscaled too far, got scale=${state.contentScale}`,
      );
    }
    if (
      state.docScrollWidth > state.viewportWidth + 1 ||
      state["game-content"].right > state.viewportWidth + 1 ||
      state["game-content"].left < -1
    ) {
      throw new Error(
        `${label}: game over content overflows horizontally ` +
          `(docScrollWidth=${state.docScrollWidth}, ` +
          `content=[${state["game-content"].left}, ${state["game-content"].right}], ` +
          `viewport=${state.viewportWidth})`,
      );
    }
    if (
      state.card.width < Math.min(300, state.viewportWidth - 40)
    ) {
      throw new Error(
        `${label}: result card must use the available width, got ` +
          `${state.card.width} in ${state.viewportWidth}`,
      );
    }
    // Issue #199: on every screen the game-over result uses the same
    // single-column layout as mobile: the duplicate live HUD/board is hidden
    // and the result card is centered in the available width.
    if (
      !state.playLayout || state.playLayout.display !== "none" ||
      state.playLayout.width > 0 || state.playLayout.height > 0
    ) {
      throw new Error(
        `${label}: game over must hide the duplicate live play layout, got ` +
          JSON.stringify(state.playLayout),
      );
    }
    const appCenter = (state.app.left + state.app.right) / 2;
    const overlayCenter = (state["result-overlay"].left +
      state["result-overlay"].right) / 2;
    if (Math.abs(overlayCenter - appCenter) > 2) {
      throw new Error(
        `${label}: result overlay must be centered in the available width ` +
          `(overlay center=${overlayCenter}, app center=${appCenter})`,
      );
    }
    if (!contains(state["ranking-ad-overlay"], state["ad-result"])) {
      throw new Error(`${label}: ranking ad is clipped by its overlay`);
    }
    if (!contains(state.wrap, state["ranking-ad-overlay"])) {
      throw new Error(
        `${label}: ranking ad overlay spills outside its wrapper`,
      );
    }
    if (!contains(state.card, state["ranking-ad-overlay"])) {
      throw new Error(
        `${label}: ranking ad overlay spills outside result card`,
      );
    }
    if (state.overlayScroll.scrollWidth > state.overlayScroll.clientWidth + 1) {
      throw new Error(
        `${label}: ranking ad overlay has horizontal clipping/scroll`,
      );
    }
    if (rectsOverlap(state["ranking-ad-close"], state["ad-result"])) {
      throw new Error(`${label}: close button overlaps the ranking ad`);
    }
    if (rectsOverlap(state["site-footer"], state["ad-result"])) {
      throw new Error(`${label}: privacy footer overlaps the ranking ad`);
    }
    // Leave a visible gap above the fixed footer so small differences in font
    // metrics/wrapping cannot make the ad touch or slide behind it.
    if (state["ad-result"].bottom > state["site-footer"].top - 12) {
      throw new Error(
        `${label}: ranking ad needs clearance above the privacy footer ` +
          `(ad bottom=${state["ad-result"].bottom}, ` +
          `footer top=${state["site-footer"].top})`,
      );
    }
    if (rectsOverlap(state["result-overlay"], state["game-container"])) {
      throw new Error(`${label}: result overlay covers the final game board`);
    }
    if (
      state.overlayBg !== "rgba(0, 0, 0, 0)" &&
      state.overlayBg !== "transparent"
    ) {
      throw new Error(
        `${label}: result overlay must not cover the screen with a backdrop: ` +
          state.overlayBg,
      );
    }
    if (
      state.boardSrc === 0 || state.boardNaturalWidth === 0 ||
      state.boardNaturalHeight === 0 || state["result-board"].width < 1
    ) {
      throw new Error(`${label}: final board thumbnail is not rendered`);
    }
    if (state.boardContentPixels < 100) {
      throw new Error(
        `${label}: final board thumbnail is blank ` +
          `(content pixels=${state.boardContentPixels})`,
      );
    }
    if (
      state["ad-result"].bottom > state.viewportHeight + 1 ||
      state["ad-result"].top < 0 ||
      state.card.bottom > state.viewportHeight + 1
    ) {
      throw new Error(
        `${label}: game over result and 300x300 ad must fit in the first view ` +
          `(ad bottom=${
            state["ad-result"].bottom
          }, card bottom=${state.card.bottom}, ` +
          `viewport=${state.viewportHeight})`,
      );
    }
    if (
      label.startsWith("mobile") &&
      state.bodyScrollHeight > state.viewportHeight + 40
    ) {
      throw new Error(
        `${label}: game over must not leave blank scrollable space ` +
          `(body scrollHeight=${state.bodyScrollHeight}, ` +
          `viewport=${state.viewportHeight})`,
      );
    }
  }

  Deno.test({
    name:
      "game over layout: 300x300 ranking ad, visible board, no overlay on ads (desktop)",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4187, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          viewport: { width: 1920, height: 1032 },
        });
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await reachGameOver(page);
        await assertGameOverLayout(page, "desktop 1920x1032");
        await page.locator("#ranking-ad-close").click({ timeout: 5_000 });
        await page.locator("#ranking-ad-overlay").waitFor({
          state: "hidden",
          timeout: 5_000,
        });
        await context.close();
      });
    },
  });

  Deno.test({
    name:
      "game over layout: single-column PC result without horizontal layout shift (1920x1032)",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4188, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          viewport: { width: 1920, height: 1032 },
        });
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await dismissConsentPopup(page);
        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#game-container canvas", {
          timeout: 30_000,
        });
        if (await page.locator("#guide-overlay:not([hidden])").count()) {
          for (
            const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]
          ) {
            await pressKey(page, key);
          }
          await page.locator("#guide-overlay").waitFor({
            state: "hidden",
            timeout: 5_000,
          });
        }
        const anchor = () =>
          page.evaluate(() => {
            const title = document.getElementById("site-title")!;
            const content = document.getElementById("game-content")!;
            const titleRect = title.getBoundingClientRect();
            const contentRect = content.getBoundingClientRect();
            const transform = getComputedStyle(content).transform;
            return {
              titleCenter: (titleRect.left + titleRect.right) / 2,
              titleTop: titleRect.top,
              contentCenter: (contentRect.left + contentRect.right) / 2,
              contentWidth: contentRect.width,
              scale: transform && transform !== "none"
                ? Number(transform.match(/matrix\(([^,]+)/)?.[1] ?? 1)
                : 1,
            };
          });
        const playing = await anchor();
        const deadline = Date.now() + 60_000;
        while (Date.now() < deadline) {
          if (await page.locator("#result-overlay:not([hidden])").count()) {
            break;
          }
          await pressKey(page, "ArrowUp");
          await sleep(50);
        }
        if (!(await page.locator("#result-overlay:not([hidden])").count())) {
          throw new Error("result overlay not shown");
        }
        await sleep(200);
        await assertGameOverLayout(page, "desktop 1920x1032 single-column");
        const result = await anchor();
        if (Math.abs(result.titleCenter - playing.titleCenter) > 3) {
          throw new Error(
            `PC game over shifted the title horizontally: playing=${playing.titleCenter}, result=${result.titleCenter}`,
          );
        }
        if (Math.abs(result.contentCenter - playing.contentCenter) > 3) {
          throw new Error(
            `PC game over shifted content horizontally: playing=${playing.contentCenter}, result=${result.contentCenter}`,
          );
        }
        if (Math.abs(result.titleTop - playing.titleTop) > 1) {
          throw new Error(
            `PC game over shifted the title vertically: playing=${playing.titleTop}, result=${result.titleTop}`,
          );
        }
        if (Math.abs(result.contentWidth - playing.contentWidth) > 3) {
          throw new Error(
            `PC game over resized the content column: playing=${playing.contentWidth}, result=${result.contentWidth}`,
          );
        }
        if (Math.abs(result.scale - playing.scale) > 0.01) {
          throw new Error(
            `PC game over changed viewport scale: playing=${playing.scale}, result=${result.scale}`,
          );
        }
        await context.close();
      });
    },
  });

  Deno.test({
    name:
      "game over layout: 300x300 ranking ad, visible board, no overlay on ads (mobile)",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4189, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          hasTouch: true,
          isMobile: true,
          viewport: { width: 390, height: 844 },
        });
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await reachGameOver(page);
        await assertGameOverLayout(page, "mobile 390x844");
        await context.close();
      });
    },
  });

  Deno.test({
    name:
      "game over layout: full-width readable result at reported phone size (360x840)",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4192, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          hasTouch: true,
          isMobile: true,
          viewport: { width: 360, height: 840 },
        });
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await reachGameOver(page);
        await assertGameOverLayout(page, "mobile 360x840");
        await page.locator("#ranking-ad-close").click({ timeout: 5_000 });
        await page.locator("#ranking-ad-overlay").waitFor({
          state: "hidden",
          timeout: 5_000,
        });
        await page.locator("#btn-retry").waitFor({
          state: "visible",
          timeout: 5_000,
        });
        await page.locator("#btn-retry").click({ timeout: 5_000 });
        await page.locator("#game-container canvas").waitFor({
          state: "visible",
          timeout: 5_000,
        });
        await context.close();
      });
    },
  });

  Deno.test({
    name:
      "game over layout: no horizontal overflow on narrow 320px phone",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4191, async (ORIGIN, browser) => {
        const context = await browser.newContext({
          hasTouch: true,
          isMobile: true,
          viewport: { width: 320, height: 700 },
        });
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await reachGameOver(page);
        await assertGameOverLayout(page, "narrow 320x700", {
          allowAdDownscale: true,
        });
        await context.close();
      });
    },
  });
}
