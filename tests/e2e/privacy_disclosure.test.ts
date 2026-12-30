// deno-lint-ignore-file

// Behavioral E2E tests for issue #141 ("Google アナリティクス利用の開示").
// These assert what the user actually sees and can do in the rendered page,
// instead of matching strings in HTML/CSS source files.
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");

  const GA_ID = "G-RMH8Q8RB96";
  const DATA_USE_URL =
    "https://policies.google.com/technologies/partner-sites?hl=ja";
  const OPT_OUT_URL = "https://tools.google.com/dlpage/gaoptout?hl=ja";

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

  async function newOfflineContext(
    browser: any,
    origin: string,
    options: Record<string, unknown> = {},
  ): Promise<any> {
    const context = await browser.newContext(options);
    // Serve only local files; external ad/analytics scripts must not make the
    // behavioral tests depend on third-party availability.
    await context.route("**/*", (route: any) => {
      if (route.request().url().startsWith(origin)) return route.continue();
      // Documents (e.g. target=_blank disclosure links) are fulfilled with an
      // empty page so the popup keeps the requested URL without network access;
      // all other third-party resources are simply aborted.
      if (route.request().resourceType() === "document") {
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body:
            "<!doctype html><html><head><title></title></head><body></body></html>",
        });
      }
      return route.abort();
    });
    return context;
  }

  async function assertFooterVisible(
    page: any,
    screen: string,
  ): Promise<string> {
    const footer = page.locator("#site-footer.privacy-note");
    await footer.waitFor({ state: "visible", timeout: 10_000 });
    const box = await footer.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      throw new Error(`privacy footer must be rendered on ${screen}`);
    }
    await footer.scrollIntoViewIfNeeded();
    const state = await page.evaluate(() => {
      const el = document.getElementById("site-footer");
      if (!(el instanceof HTMLElement)) return null;
      const rect = el.getBoundingClientRect();
      const top = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return {
        visible: el.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
        obscured: top === null || !el.contains(top),
        text: el.innerText,
      };
    });
    if (!state || !state.visible || state.obscured) {
      throw new Error(
        `privacy footer must be visible and unobscured on ${screen}`,
      );
    }
    return state.text;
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

  Deno.test({
    name: "privacy: GA4 runs on the page and the disclosure links work",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4180, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });

        const gaConfigured = await page.evaluate((id: string) => {
          const layer = (globalThis as any).dataLayer;
          // gtag pushes `arguments` objects into dataLayer.
          return Array.isArray(layer) &&
            layer.some((entry: any) =>
              entry && entry[0] === "config" && entry[1] === id
            );
        }, GA_ID);
        if (!gaConfigured) {
          throw new Error(`GA4 must be configured for ${GA_ID}`);
        }

        const landmark = page.getByRole("contentinfo", {
          name: "プライバシー情報",
        });
        if (!(await landmark.isVisible())) {
          throw new Error(
            "privacy disclosure must be exposed as a visible contentinfo landmark",
          );
        }

        const text = await assertFooterVisible(page, "title screen");
        for (
          const phrase of [
            "Google アナリティクス",
            "アクセス情報",
            "関連付け",
          ]
        ) {
          if (!text.includes(phrase)) {
            throw new Error(`disclosure text must include ${phrase}`);
          }
        }

        const links = page.locator("#site-footer a");
        const count = await links.count();
        if (count !== 2) {
          throw new Error(`expected 2 disclosure links, got ${count}`);
        }
        const expected = [DATA_USE_URL, OPT_OUT_URL];
        for (let i = 0; i < expected.length; i++) {
          const link = links.nth(i);
          const href = await link.getAttribute("href");
          if (href !== expected[i]) {
            throw new Error(
              `link ${i} href must be ${expected[i]}, got ${href}`,
            );
          }
          if (await link.getAttribute("target") !== "_blank") {
            throw new Error(`link ${i} must open in a new tab`);
          }
          if (
            await link.getAttribute("rel") !== "noopener noreferrer"
          ) {
            throw new Error(`link ${i} must use noopener noreferrer`);
          }
          const [popup] = await Promise.all([
            context.waitForEvent("page"),
            link.click(),
          ]);
          if (!popup.url().startsWith(expected[i])) {
            throw new Error(
              `clicking link ${i} must open ${expected[i]}, got ${popup.url()}`,
            );
          }
          await popup.close();
        }
        await context.close();
      });
    },
  });

  Deno.test({
    name: "privacy: disclosure remains visible during play and on game over",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4181, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertFooterVisible(page, "title screen");

        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#screen-playing:not([hidden])", {
          timeout: 15_000,
        });
        await completeGuideKeyboard(page);
        await assertFooterVisible(page, "playing screen");

        const deadline = Date.now() + 60_000;
        while (
          Date.now() < deadline &&
          !(await page.locator("#result-overlay:not([hidden])").count())
        ) {
          await pressKey(page, "ArrowUp");
          await sleep(50);
        }
        if (!(await page.locator("#result-overlay:not([hidden])").count())) {
          throw new Error("result overlay not shown");
        }
        await assertFooterVisible(page, "game over screen");
        await context.close();
      });
    },
  });

  Deno.test({
    name: "privacy: disclosure is visible on mobile screens",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4182, async (ORIGIN, browser) => {
        const mobile = await newOfflineContext(browser, ORIGIN, {
          hasTouch: true,
          isMobile: true,
          viewport: { width: 390, height: 844 },
        });
        const page = await mobile.newPage();
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertFooterVisible(page, "mobile title screen");

        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#screen-playing:not([hidden])", {
          timeout: 15_000,
        });
        await assertFooterVisible(page, "mobile playing screen");
        await mobile.close();
      });
    },
  });
}
