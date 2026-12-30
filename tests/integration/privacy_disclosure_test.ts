/**
 * Structural regression tests for issue #141
 * ("Google アナリティクス利用の開示").
 *
 * The site loads Google Analytics unconditionally, so the privacy disclosure
 * must be visible on every screen and must point to Google's official
 * explanation of data use as well as the opt-out option.
 */
import {
  assert,
  assertMatch,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";

const html = await Deno.readTextFile(
  new URL("../../public/index.html", import.meta.url),
);
const css = await Deno.readTextFile(
  new URL("../../public/style.css", import.meta.url),
);

Deno.test("privacy: site-wide footer discloses Google Analytics usage and data association", () => {
  const footer = html.match(/<footer\b[^>]*id="site-footer"[^>]*>([\s\S]*?)<\/footer>/);
  assert(footer, "index.html must have a site-wide #site-footer");
  const note = footer[1];
  assert(note.includes("Google アナリティクス"), "must name Google Analytics");
  assert(note.includes("アクセス情報"), "must mention traffic/access data");
  assert(note.includes("関連付け"), "must disclose association with subject data");
  assertMatch(css, /\.privacy-note\s*\{/, "style.css must style .privacy-note");
});

Deno.test("privacy: footer links to Google's data-use explanation and opt-out", () => {
  const footer = html.match(/<footer\b[^>]*id="site-footer"[^>]*>([\s\S]*?)<\/footer>/);
  assert(footer, "index.html must have a site-wide #site-footer");
  const note = footer[1];

  assert(
    note.includes("https://policies.google.com/technologies/partner-sites?hl=ja"),
    "must link to Google's official explanation of data use",
  );
  assert(
    note.includes("https://tools.google.com/dlpage/gaoptout?hl=ja"),
    "must link to the Google Analytics opt-out add-on",
  );
  const links = [...note.matchAll(/<a\s+([^>]+)>/g)].map((m) => m[1]);
  assert(links.length >= 2, "disclosure must contain both external links");
  for (const attrs of links) {
    assert(attrs.includes('target="_blank"'), "external links open in a new tab");
    assert(
      attrs.includes('rel="noopener noreferrer"'),
      "external links must use noopener noreferrer",
    );
  }
});

Deno.test("privacy: disclosure matches the GA4 property configured on the page", () => {
  assertMatch(html, /G-RMH8Q8RB96/, "GA4 measurement ID must be present");
  const footerIndex = html.indexOf('<footer id="site-footer"');
  const playingStart = html.indexOf('<section id="screen-playing"');
  const playingEnd = html.indexOf("</section>", playingStart);
  assert(
    footerIndex > playingEnd,
    "disclosure footer must be outside all screen sections so it stays visible during play",
  );
});
