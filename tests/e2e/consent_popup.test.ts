// deno-lint-ignore-file

// Behavioral E2E tests for issues #187 and #189:
// 「同意・不同意の意思表示が終わったらポップアップを閉じる」
// 「同意・不同意の意思確認が取れたらその枠ごと非表示化」
if ((await Deno.permissions.query({ name: "sys" })).state === "granted") {
  const { chromium } = await import("playwright");

  const GA_ID = "G-RMH8Q8RB96";
  const GA_SCRIPT_URL =
    `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;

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
    await context.route("**/*", (route: any) => {
      if (route.request().url().startsWith(origin)) return route.continue();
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

  async function assertPopupVisible(page: any, label: string): Promise<void> {
    const state = await page.evaluate(() => {
      const popup = document.getElementById("consent-popup");
      const controls = document.getElementById("analytics-consent");
      if (!(popup instanceof HTMLElement) ||
        !(controls instanceof HTMLElement)) return null;
      return {
        popupVisible: popup.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
        controlsVisible: controls.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
        role: popup.getAttribute("role"),
        modal: popup.getAttribute("aria-modal"),
      };
    });
    if (
      !state || !state.popupVisible || !state.controlsVisible ||
      state.role !== "dialog" || state.modal !== "true"
    ) {
      throw new Error(`consent popup must be visible on ${label}: ${JSON.stringify(state)}`);
    }
    await page.locator("#consent-popup").waitFor({
      state: "visible",
      timeout: 10_000,
    });
  }

  async function assertPopupClosed(page: any, label: string): Promise<void> {
    await page.locator("#consent-popup").waitFor({
      state: "hidden",
      timeout: 10_000,
    });
    const state = await page.evaluate(() => {
      const popup = document.getElementById("consent-popup");
      const controls = document.getElementById("analytics-consent");
      return {
        popupHidden: popup instanceof HTMLElement && popup.hidden,
        controlsHidden: controls instanceof HTMLElement && controls.hidden,
        obscured: (() => {
          if (!(popup instanceof HTMLElement)) return true;
          const r = popup.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })(),
      };
    });
    if (!state || !state.popupHidden || !state.controlsHidden || state.obscured) {
      throw new Error(`consent popup must be closed on ${label}: ${JSON.stringify(state)}`);
    }
  }

  async function readStoredConsent(page: any): Promise<string | null> {
    return await page.evaluate(() =>
      globalThis.localStorage.getItem("analytics_consent")
    );
  }

  async function assertFooterSettingsOnly(
    page: any,
    label: string,
  ): Promise<void> {
    const state = await page.evaluate(() => {
      const footer = document.getElementById("site-footer");
      const visible = (id: string) => {
        const el = document.getElementById(id);
        return el instanceof HTMLElement &&
          el.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          });
      };
      if (!(footer instanceof HTMLElement)) return null;
      const style = getComputedStyle(footer);
      const rect = footer.getBoundingClientRect();
      const top = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return {
        footerVisible: footer.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
        obscured: top === null || !footer.contains(top),
        frameBackground: style.backgroundColor,
        frameBorder: style.borderTopStyle,
        frameBlur: style.backdropFilter,
        text: footer.innerText.trim(),
        settings: visible("consent-settings"),
        status: visible("consent-status"),
        toggle: visible("privacy-toggle"),
        details: visible("privacy-details"),
        visibleButtons: Array.from(footer.querySelectorAll("button"))
          .filter((b) =>
            b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
          .map((b) => b.id),
        visibleLinks: Array.from(footer.querySelectorAll("a"))
          .filter((a) =>
            a.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
          .length,
      };
    });
    if (
      !state || !state.footerVisible || state.obscured || !state.settings ||
      state.status || state.toggle || state.details ||
      state.text !== "同意設定" ||
      state.visibleButtons.join(",") !== "consent-settings" ||
      state.visibleLinks !== 0 ||
      state.frameBackground !== "rgba(0, 0, 0, 0)" ||
      state.frameBorder !== "none" ||
      state.frameBlur !== "none"
    ) {
      throw new Error(
        `consent notice frame must be hidden and only the settings button remain on ${label}: ` +
          JSON.stringify(state),
      );
    }
  }

  Deno.test({
    name: "consent popup: accepting closes it, persists consent and never reappears",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4185, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        const gaRequests = trackGaRequests(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupVisible(page, "first visit");
        if (gaRequests.length !== 0) {
          throw new Error("GA must not fire before consent");
        }

        await page.locator("#consent-accept").click({ timeout: 10_000 });
        await assertPopupClosed(page, "after accepting");
        if (await readStoredConsent(page) !== "granted") {
          throw new Error("accepting must store granted consent in browser");
        }
        await assertFooterSettingsOnly(page, "after accepting");
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline && !gaRequests.includes(GA_SCRIPT_URL)) {
          await sleep(50);
        }
        if (!gaRequests.includes(GA_SCRIPT_URL)) {
          throw new Error("GA must be enabled after accepting");
        }

        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupClosed(page, "after reload with granted consent");
        await assertFooterSettingsOnly(
          page,
          "after reload with granted consent",
        );
        if (await readStoredConsent(page) !== "granted") {
          throw new Error("stored consent must survive reload");
        }
        // A new page in the same browser context must not see the popup again.
        const secondPage = await context.newPage();
        await secondPage.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await secondPage.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupClosed(secondPage, "second page with granted consent");
        await assertFooterSettingsOnly(
          secondPage,
          "second page with granted consent",
        );
        await secondPage.close();
        await context.close();
      });
    },
  });

  Deno.test({
    name: "consent popup: declining closes it, keeps GA inactive and does not reappear",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4186, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        const gaRequests = trackGaRequests(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupVisible(page, "first visit");

        await page.locator("#consent-decline").click({ timeout: 10_000 });
        await assertPopupClosed(page, "after declining");
        if (await readStoredConsent(page) !== "denied") {
          throw new Error("declining must store denied consent in browser");
        }
        await assertFooterSettingsOnly(page, "after declining");
        if (gaRequests.length !== 0) {
          throw new Error("GA must stay inactive after declining");
        }

        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupClosed(page, "after reload with denied consent");
        await assertFooterSettingsOnly(
          page,
          "after reload with denied consent",
        );
        if (gaRequests.length !== 0) {
          throw new Error("GA must stay inactive after reload with denied consent");
        }
        await context.close();
      });
    },
  });

  Deno.test({
    name: "consent popup: settings reopens it so consent can be revoked and re-granted",
    sanitizeResources: false,
    sanitizeOps: false,
    async fn() {
      await withServer(4193, async (ORIGIN, browser) => {
        const context = await newOfflineContext(browser, ORIGIN);
        const page = await context.newPage();
        const gaRequests = trackGaRequests(page);
        await page.goto(`${ORIGIN}/index.html?e2e=1`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("#site-title", { timeout: 10_000 });
        await assertPopupVisible(page, "first visit");
        await page.locator("#consent-accept").click({ timeout: 10_000 });
        await assertPopupClosed(page, "after accepting");
        await assertFooterSettingsOnly(page, "after accepting");

        await page.locator("#consent-settings").click({ timeout: 10_000 });
        await assertPopupVisible(page, "reopened from settings");
        if (await page.locator("#consent-accept").isVisible()) {
          throw new Error("reopened popup must offer revocation when granted");
        }
        await page.locator("#consent-decline").click({ timeout: 10_000 });
        await assertPopupClosed(page, "after revoking");
        await assertFooterSettingsOnly(page, "after revoking");
        if (await readStoredConsent(page) !== "denied") {
          throw new Error("revoking must store denied consent");
        }
        const updates = await page.evaluate(() =>
          ((globalThis as any).dataLayer || []).filter(
            (entry: any) =>
              entry && entry[0] === "consent" && entry[1] === "update",
          )
        );
        if (!updates.some((entry: any) => entry[2]?.analytics_storage === "denied")) {
          throw new Error("revoking must update GA consent to denied");
        }

        await page.locator("#consent-settings").click({ timeout: 10_000 });
        await assertPopupVisible(page, "reopened after revoking");
        await page.locator("#consent-accept").click({ timeout: 10_000 });
        await assertPopupClosed(page, "after re-granting");
        await assertFooterSettingsOnly(page, "after re-granting");
        if (await readStoredConsent(page) !== "granted") {
          throw new Error("re-granting must store granted consent");
        }
        const regranted = await page.evaluate(() =>
          ((globalThis as any).dataLayer || []).some(
            (entry: any) =>
              entry && entry[0] === "consent" && entry[1] === "update" &&
              entry[2]?.analytics_storage === "granted",
          )
        );
        if (!regranted) {
          throw new Error("re-granting must update GA consent to granted");
        }
        if (!gaRequests.includes(GA_SCRIPT_URL)) {
          throw new Error("GA must remain active after re-granting");
        }
        await context.close();
      });
    },
  });
}
