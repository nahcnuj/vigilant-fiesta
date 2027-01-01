// deno-lint-ignore-file

// Behavioral E2E tests for issues #141, #143, #146 and #189
// ("Google アナリティクス利用の開示" / 開示改善 / 開示がプレイの邪魔にならないこと /
//  "同意・不同意の意思確認が取れたらその枠ごと非表示化").
// These assert what the user actually sees and can do in the rendered page,
// instead of matching strings in HTML/CSS source files.
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");

  const GA_ID = "G-RMH8Q8RB96";
  const GA_SCRIPT_URL =
    `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  const DATA_USE_URL =
    "https://policies.google.com/technologies/partner-sites?hl=ja";
  const OPT_OUT_URL = "https://tools.google.com/dlpage/gaoptout?hl=ja";
  const MAX_COMPACT_HEIGHT = 80;
  const MAX_COMPACT_HEIGHT_MOBILE = 96;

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

  async function dismissConsentPopup(
    page: any,
    choice: "accept" | "decline" = "decline",
  ): Promise<void> {
    if (!(await page.locator("#consent-popup").isVisible())) return;
    await page.locator(`#consent-${choice}`).click({ timeout: 10_000 });
    await page.locator("#consent-popup").waitFor({
      state: "hidden",
      timeout: 10_000,
    });
  }

  async function openConsentSettings(page: any): Promise<void> {
    await page.locator("#consent-settings").click({ timeout: 10_000 });
    await page.locator("#consent-popup").waitFor({
      state: "visible",
      timeout: 10_000,
    });
  }

  async function expandDisclosure(page: any): Promise<void> {
    if (!(await page.locator("#consent-popup").isVisible())) {
      await openConsentSettings(page);
    }
    if (await page.locator("#consent-popup-details").isHidden()) {
      await page.locator("#consent-popup-toggle").click({ timeout: 10_000 });
    }
    await page.locator("#consent-popup-details").waitFor({
      state: "visible",
      timeout: 10_000,
    });
    const expanded = await page.locator("#consent-popup-toggle").getAttribute(
      "aria-expanded",
    );
    if (expanded !== "true") {
      throw new Error("expanding disclosure must set aria-expanded=true");
    }
  }

  async function collapseDisclosure(page: any): Promise<void> {
    if (!(await page.locator("#consent-popup").isVisible())) {
      await openConsentSettings(page);
    }
    if (await page.locator("#consent-popup-details").isVisible()) {
      await page.locator("#consent-popup-toggle").click({ timeout: 10_000 });
    }
    await page.locator("#consent-popup-details").waitFor({
      state: "hidden",
      timeout: 10_000,
    });
    const expanded = await page.locator("#consent-popup-toggle").getAttribute(
      "aria-expanded",
    );
    if (expanded !== "false") {
      throw new Error("collapsing disclosure must set aria-expanded=false");
    }
  }

  async function assertFooterVisible(
    page: any,
    screen: string,
  ): Promise<void> {
    const footer = page.locator("#site-footer.privacy-note");
    await footer.waitFor({ state: "visible", timeout: 10_000 });
    const box = await footer.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      throw new Error(`privacy footer must be rendered on ${screen}`);
    }
    const state = await page.evaluate(() => {
      const el = document.getElementById("site-footer");
      const visible = (id: string) => {
        const node = document.getElementById(id);
        return node instanceof HTMLElement &&
          node.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          });
      };
      if (!(el instanceof HTMLElement)) return null;
      const style = getComputedStyle(el);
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
        frameBackground: style.backgroundColor,
        frameBorder: style.borderTopStyle,
        frameBlur: style.backdropFilter,
        text: el.innerText.trim(),
        settings: visible("consent-settings"),
        status: visible("consent-status"),
        toggle: visible("privacy-toggle"),
        details: visible("privacy-details"),
        visibleButtons: Array.from(el.querySelectorAll("button"))
          .filter((b) =>
            b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
          .map((b) => b.id),
        visibleLinks: Array.from(el.querySelectorAll("a"))
          .filter((a) =>
            a.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
          .length,
      };
    });
    if (
      !state || !state.visible || state.obscured || !state.settings ||
      state.status || state.toggle || state.details ||
      state.text !== "同意設定" ||
      state.visibleButtons.join(",") !== "consent-settings" ||
      state.visibleLinks !== 0 ||
      state.frameBackground !== "rgba(0, 0, 0, 0)" ||
      state.frameBorder !== "none" ||
      state.frameBlur !== "none"
    ) {
      throw new Error(
        `settled privacy footer must hide the consent frame and show only the settings button on ${screen}: ` +
          JSON.stringify(state),
      );
    }
  }

  async function assertFooterNoticeFrame(
    page: any,
    screen: string,
  ): Promise<void> {
    const state = await page.evaluate(() => {
      const el = document.getElementById("site-footer");
      const status = document.getElementById("consent-status");
      if (!(el instanceof HTMLElement) || !(status instanceof HTMLElement)) {
        return null;
      }
      const style = getComputedStyle(el);
      return {
        background: style.backgroundColor,
        border: style.borderTopStyle,
        statusVisible: status.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
      };
    });
    if (
      !state || !state.statusVisible ||
      state.background === "rgba(0, 0, 0, 0)" || state.border === "none"
    ) {
      throw new Error(
        `undecided privacy notice frame must remain visible on ${screen}: ` +
          JSON.stringify(state),
      );
    }
  }

  async function assertCompactFooter(
    page: any,
    screen: string,
    maxHeight = MAX_COMPACT_HEIGHT,
  ): Promise<void> {
    const state = await page.evaluate(() => {
      const el = document.getElementById("site-footer");
      if (!(el instanceof HTMLElement)) return null;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const interactive = Array.from(
        el.querySelectorAll("a, button, #consent-status"),
      ).filter((node) =>
        node instanceof HTMLElement &&
        node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      );
      const outside = interactive.filter((node) => {
        const r = node.getBoundingClientRect();
        return r.top < 0 || r.bottom > vh;
      }).map((node) => node.id || node.textContent?.trim().slice(0, 30));
      const top = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      const overlaps = (other: Element | null) => {
        if (!other) return false;
        const r = other.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        return rect.left < r.right && rect.right > r.left &&
          rect.top < r.bottom && rect.bottom > r.top;
      };
      return {
        scrollY: window.scrollY,
        atBottomOfApp: el.parentElement?.lastElementChild === el,
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        vh,
        visible: el.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
        obscured: top === null || !el.contains(top),
        outside,
        overlapsHeader: overlaps(document.getElementById("site-header")),
        overlapsStart: overlaps(document.getElementById("btn-start")),
        overlapsBoard: overlaps(document.getElementById("game-container")),
      };
    });
    if (!state) throw new Error(`privacy footer missing on ${screen}`);
    if (!state.atBottomOfApp) {
      throw new Error(`privacy footer HTML must remain at the bottom on ${screen}`);
    }
    if (state.scrollY !== 0) {
      throw new Error(
        `expected no scrolling on ${screen}, got ${state.scrollY}`,
      );
    }
    if (
      !state.visible || state.obscured || state.top < 0 ||
      state.bottom > state.vh || state.height > maxHeight ||
      state.outside.length > 0
    ) {
      throw new Error(
        `compact privacy bar must fit in the first view on ${screen}: ` +
          `top=${state.top}, bottom=${state.bottom}, height=${state.height}, ` +
          `vh=${state.vh}, obscured=${state.obscured}, ` +
          `outside=${state.outside.join(", ")}`,
      );
    }
    if (
      state.overlapsHeader || state.overlapsStart || state.overlapsBoard
    ) {
      throw new Error(
        `compact privacy bar must not obstruct the game on ${screen}: ` +
          `header=${state.overlapsHeader}, start=${state.overlapsStart}, ` +
          `board=${state.overlapsBoard}`,
      );
    }
  }

  function trackGaRequests(page: any): string[] {
    const urls: string[] = [];
    page.on("request", (req: any) => {
      const url: string = req.url();
      if (url.startsWith("https://www.googletagmanager.com/gtag/js")) {
        urls.push(url);
      }
    });
    return urls;
  }

  async function assertGaInactive(
    page: any,
    requests: string[],
  ): Promise<void> {
    if (requests.length !== 0) {
      throw new Error(
        `GA script must not be requested before consent: ${requests.join(", ")}`,
      );
    }
    const state = await page.evaluate((id: string) => {
      const w = globalThis as any;
      const layer = w.dataLayer;
      // gtag pushes `arguments` objects into dataLayer.
      return {
        configured: Array.isArray(layer) &&
          layer.some((entry: any) =>
            entry && entry[0] === "config" && entry[1] === id
          ),
        hasGtag: typeof w.gtag !== "undefined",
      };
    }, GA_ID);
    if (state.configured) {
      throw new Error("GA config must not be pushed before consent");
    }
    if (state.hasGtag) {
      throw new Error("gtag must not be defined before consent");
    }
  }

  async function assertGaActive(page: any, requests: string[]): Promise<void> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline && !requests.includes(GA_SCRIPT_URL)) {
      await sleep(50);
    }
    if (!requests.includes(GA_SCRIPT_URL)) {
      throw new Error(
        `GA script must be requested after consent (${GA_SCRIPT_URL}), got: ${requests.join(", ")}`,
      );
    }
    await page.waitForFunction((id: string) => {
      const layer = (globalThis as any).dataLayer;
      return Array.isArray(layer) &&
        layer.some((entry: any) => entry && entry[0] === "config" && entry[1] === id);
    }, GA_ID, { timeout: 10_000 });
    const hasGtag = await page.evaluate(
      () => typeof (globalThis as any).gtag === "function",
    );
    if (!hasGtag) {
      throw new Error("gtag must be available after consent");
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
    name: "privacy: GA4 fires only after consent and the disclosure links work",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4180, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        const gaRequests = trackGaRequests(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertGaInactive(page, gaRequests);
        await assertFooterNoticeFrame(page, "before deciding");
        await dismissConsentPopup(page, "decline");

        const landmark = page.getByRole("contentinfo", {
          name: "プライバシー情報",
        });
        if (!(await landmark.isVisible())) {
          throw new Error(
            "privacy disclosure must be exposed as a visible contentinfo landmark",
          );
        }
        await assertCompactFooter(page, "title screen");

        await assertFooterVisible(page, "title screen");
        await expandDisclosure(page);
        const text = await page.locator("#consent-popup-details").innerText();
        for (
          const phrase of [
            "Google アナリティクス",
            "アクセス情報",
            "関連付け",
            "ランキング",
            "スコア",
          ]
        ) {
          if (!text.includes(phrase)) {
            throw new Error(`disclosure text must include ${phrase}`);
          }
        }

        const links = page.locator("#consent-popup-details a");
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
        await collapseDisclosure(page);
        await page.locator("#consent-accept").click({ timeout: 10_000 });
        await page.locator("#consent-popup").waitFor({
          state: "hidden",
          timeout: 10_000,
        });
        await assertGaActive(page, gaRequests);
        await assertFooterVisible(page, "title screen after consent");
        await assertCompactFooter(page, "title screen after consent");

        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertGaActive(page, gaRequests);
        await assertCompactFooter(page, "title screen after reload");
        await context.close();
      });
    },
  });

  Deno.test({
    name: "privacy: declining consent keeps the GA4 tag inactive",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4183, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        const gaRequests = trackGaRequests(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertGaInactive(page, gaRequests);

        await dismissConsentPopup(page, "decline");
        await assertFooterVisible(page, "title screen after declining");
        await assertGaInactive(page, gaRequests);

        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertGaInactive(page, gaRequests);

        await openConsentSettings(page);
        await page.locator("#consent-accept").click({ timeout: 10_000 });
        await assertGaActive(page, gaRequests);

        await openConsentSettings(page);
        await page.locator("#consent-decline").click({ timeout: 10_000 });
        await assertFooterVisible(page, "title screen after revoking");
        const consentUpdates = await page.evaluate(
          () =>
            ((globalThis as any).dataLayer || []).filter(
              (entry: any) => entry && entry[0] === "consent" &&
                entry[1] === "update",
            ),
        );
        if (
          !consentUpdates.some(
            (entry: any) => entry[2]?.analytics_storage === "denied",
          )
        ) {
          throw new Error("revoking consent must update GA consent to denied");
        }
        await openConsentSettings(page);
        await page.locator("#consent-accept").click({ timeout: 10_000 });
        if (
          !(await page.evaluate(
            () =>
              ((globalThis as any).dataLayer || []).some(
                (entry: any) =>
                  entry && entry[0] === "consent" &&
                  entry[1] === "update" &&
                  entry[2]?.analytics_storage === "granted",
              ),
          ))
        ) {
          throw new Error("re-granting consent must update GA consent to granted");
        }
        await context.close();
      });
    },
  });

  Deno.test({
    name: "privacy: disclosure stays compact and accessible during play and on game over",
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
        await dismissConsentPopup(page, "decline");
        await assertCompactFooter(page, "title screen");
        await assertFooterVisible(page, "title screen");

        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#screen-playing:not([hidden])", {
          timeout: 15_000,
        });
        await completeGuideKeyboard(page);
        await assertCompactFooter(page, "playing screen");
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
        await assertCompactFooter(page, "game over screen");
        await assertFooterVisible(page, "game over screen");
        await context.close();
      });
    },
  });

  Deno.test({
    name: "privacy: disclosure is compact and accessible on mobile screens",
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
        await dismissConsentPopup(page, "decline");
        await assertCompactFooter(
          page,
          "mobile title screen",
          MAX_COMPACT_HEIGHT_MOBILE,
        );
        await assertFooterVisible(page, "mobile title screen");

        await page.locator("#btn-start").click({ timeout: 15_000 });
        await page.waitForSelector("#screen-playing:not([hidden])", {
          timeout: 15_000,
        });
        await assertCompactFooter(
          page,
          "mobile playing screen",
          MAX_COMPACT_HEIGHT_MOBILE,
        );
        await assertFooterVisible(page, "mobile playing screen");
        await mobile.close();
      });
    },
  });

  Deno.test({
    name: "privacy: compact disclosure fits in the first view without obstructing gameplay",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4184, async (ORIGIN, browser) => {
        const viewports = [
          {
            name: "desktop 1280x720",
            options: { viewport: { width: 1280, height: 720 } },
          },
          {
            name: "desktop 1366x768",
            options: { viewport: { width: 1366, height: 768 } },
          },
          {
            name: "wide desktop 1920x1032",
            options: { viewport: { width: 1920, height: 1032 } },
          },
          {
            name: "mobile 390x844",
            options: {
              hasTouch: true,
              isMobile: true,
              viewport: { width: 390, height: 844 },
            },
          },
        ];
        for (const vp of viewports) {
          const maxHeight = vp.options.hasTouch
            ? MAX_COMPACT_HEIGHT_MOBILE
            : MAX_COMPACT_HEIGHT;
          const context = await newOfflineContext(browser, ORIGIN, vp.options);
          const page = await context.newPage();
          await page.goto(`${ORIGIN}/index.html?e2e=1`, {
            waitUntil: "domcontentloaded",
            timeout: 30_000,
          });
          await page.waitForSelector("#site-title", { timeout: 10_000 });
          await dismissConsentPopup(page, "decline");
          await assertCompactFooter(page, `${vp.name} title screen`, maxHeight);
          await assertFooterVisible(page, `${vp.name} title screen`);

          await page.locator("#btn-start").click({ timeout: 15_000 });
          await page.waitForSelector("#screen-playing:not([hidden])", {
            timeout: 15_000,
          });
          await assertCompactFooter(page, `${vp.name} playing screen`, maxHeight);
          await assertFooterVisible(page, `${vp.name} playing screen`);
          await context.close();
        }
      });
    },
  });
}
