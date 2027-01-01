import { assertEquals, assert } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { parseHTML } from "npm:linkedom@0.18.0";
import { buildShareText, dataUrlToFile, renderShareButtons } from "./social-share.ts";

Deno.test("buildShareText formats score to two decimal places with URL and hashtag", () => {
  const text = buildShareText(123.456, "https://example.com/");
  assertEquals(
    text,
    "スコアは 123.46 でした。 https://example.com/ #MathchThree",
  );
});

Deno.test("buildShareText formats integer score to two decimal places", () => {
  const text = buildShareText(0, "https://example.com/");
  assertEquals(
    text,
    "スコアは 0.00 でした。 https://example.com/ #MathchThree",
  );
});

Deno.test("dataUrlToFile converts valid PNG data URL to File object", () => {
  const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const file = dataUrlToFile(dataUrl, "final-board.png");
  assert(file !== null);
  assertEquals(file?.name, "final-board.png");
  assertEquals(file?.type, "image/png");
});

Deno.test("dataUrlToFile returns null for null or invalid data URL", () => {
  assertEquals(dataUrlToFile(null, "final-board.png"), null);
  assertEquals(dataUrlToFile("invalid", "final-board.png"), null);
});

Deno.test("LINE share button uses the official LINE brand icon geometry", () => {
  const { document } = parseHTML("<!DOCTYPE html><html><body></body></html>");
  const g = globalThis as unknown as { document?: unknown };
  const prevDocument = g.document;
  Object.defineProperty(globalThis, "document", {
    value: document,
    configurable: true,
    writable: true,
  });
  try {
    const container = document.createElement("div");
    renderShareButtons(container, { score: 1, url: "https://example.com/" });

    const lineBtn = container.querySelector(".share-line") as HTMLElement;
    assert(lineBtn !== null);
    assertEquals(lineBtn.getAttribute("aria-label"), "LINEで送る");
    assert(
      (lineBtn.getAttribute("href") ?? "").startsWith(
        "https://social-plugins.line.me/lineit/share?url=",
      ),
    );

    const svg = lineBtn.querySelector("svg");
    const path = lineBtn.querySelector("path");
    assert(svg !== null);
    assert(path !== null);
    assertEquals(svg.getAttribute("viewBox"), "0 0 24 24");
    assertEquals(path.getAttribute("fill"), "currentColor");

    // Official LINE_Brand_icon_RGB.ai (https://www.line.me/en/logo) white speech
    // bubble scaled to fill the 24x24 viewBox, with the four "LINE" letter
    // cutouts shown by the green (#06c755) button background.
    const d = path.getAttribute("d") ?? "";
    assert(d.startsWith("M24 10.12C24 4.75 18.62 0.38 12 0.38"));
    for (const letterStart of [
      "M7.54 13.22", // L
      "M9.57 7.53", // I
      "M15.36 7.53", // N
      "M20.01 13.22", // E
    ]) {
      assert(
        d.includes(letterStart),
        `missing official letter path: ${letterStart}`,
      );
    }
  } finally {
    Object.defineProperty(globalThis, "document", {
      value: prevDocument,
      configurable: true,
      writable: true,
    });
  }
});
