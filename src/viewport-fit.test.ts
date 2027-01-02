import { assert, assertEquals } from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { computeViewportFit } from "./viewport-fit.ts";

function scaledExtentCenterX(
  input: { contentLeft: number; contentWidth: number; naturalW: number },
  result: { scale: number; dx: number },
): number {
  // transform-origin is "top center" of the clamped content box.
  const originX = input.contentLeft + input.contentWidth / 2;
  const scaledOrigin = originX + result.dx;
  return scaledOrigin + (input.contentLeft + input.naturalW / 2 - originX) * result.scale;
}

Deno.test("computeViewportFit keeps the ranking ad clear of a 2-line wrapped footer on 320x700", () => {
  // Values measured after the mobile layout viewport has settled back to 320px
  // on the Playwright container fonts (footer text wraps to 2 lines + buttons).
  const input = {
    availW: 296,
    vh: 700,
    baseTop: 12,
    contentLeft: 12,
    contentWidth: 296,
    appLeft: 12,
    appWidth: 296,
    appTop: 12,
    naturalW: 334,
    naturalH: 760.546875,
    visibleOffset: 686.1875,
    padBottom: 24,
    footerH: 78.140625,
    footerTop: 613.859375,
    resultShown: true,
  };
  const result = computeViewportFit(input);

  assert(result.scale >= 0.8, `scale must be >= 0.8, got ${result.scale}`);
  const scaledAdBottom = input.baseTop + input.visibleOffset * result.scale;
  assert(
    scaledAdBottom < input.footerTop - 12,
    `ad bottom (${scaledAdBottom}) must stay more than 12px above footer top (${input.footerTop})`,
  );
  // Result card width must stay >= min(300, viewportWidth - 40) = 280px.
  const scaledCardWidth = input.naturalW * result.scale;
  assert(
    scaledCardWidth >= 280,
    `result card must stay wide enough, got ${scaledCardWidth}`,
  );
  assert(Math.abs(scaledExtentCenterX(input, result) - 160) < 0.5);
});

Deno.test("computeViewportFit never exceeds widthCap on game over even with tight footer clearance", () => {
  const input = {
    availW: 296,
    vh: 700,
    baseTop: 12,
    contentLeft: 12,
    contentWidth: 296,
    appLeft: 12,
    appWidth: 296,
    appTop: 12,
    naturalW: 340,
    naturalH: 900,
    visibleOffset: 820,
    padBottom: 24,
    footerH: 78.14,
    footerTop: 613.86,
    resultShown: true,
  };
  const result = computeViewportFit(input);
  assert(result.scale <= input.availW / input.naturalW);
});

Deno.test("computeViewportFit keeps minScale 0.8 floor and reserves footer space when ad cannot fit above footer", () => {
  const input = {
    availW: 296,
    vh: 520,
    baseTop: 12,
    contentLeft: 12,
    contentWidth: 296,
    appLeft: 12,
    appWidth: 296,
    appTop: 12,
    naturalW: 334,
    naturalH: 780,
    visibleOffset: 690,
    padBottom: 24,
    footerH: 78,
    footerTop: 434,
    resultShown: true,
  };
  const result = computeViewportFit(input);
  assert(result.scale >= 0.8, `scale floor must be 0.8, got ${result.scale}`);
  const scaledVisibleBottom = input.baseTop + input.visibleOffset * result.scale;
  assert(scaledVisibleBottom > input.footerTop);
  // minHeight must include content extent plus footer reserve so the page can scroll clear.
  assert(result.minHeight > Math.ceil(input.naturalH * result.scale));
});

Deno.test("computeViewportFit scales down non-result screens without the game-over floor", () => {
  const input = {
    availW: 296,
    vh: 700,
    baseTop: 12,
    contentLeft: 12,
    contentWidth: 296,
    appLeft: 12,
    appWidth: 296,
    appTop: 12,
    naturalW: 296,
    naturalH: 900,
    visibleOffset: 900,
    padBottom: 24,
    footerH: 78.14,
    footerTop: 613.86,
    resultShown: false,
  };
  const result = computeViewportFit(input);
  assert(result.scale < 0.7 && result.scale > 0.6, `unexpected scale ${result.scale}`);
});

Deno.test("computeViewportFit keeps desktop game over at 1:1 without horizontal shift", () => {
  const input = {
    availW: 720,
    vh: 1032,
    baseTop: 40,
    contentLeft: 620,
    contentWidth: 680,
    appLeft: 600,
    appWidth: 720,
    appTop: 40,
    naturalW: 680,
    naturalH: 820,
    visibleOffset: 760,
    padBottom: 24,
    footerH: 46,
    footerTop: 978,
    resultShown: true,
  };
  const result = computeViewportFit(input);
  assert(result.scale >= 1, `desktop result must not be downscaled, got ${result.scale}`);
  assert(result.dx === 0, `centered content must not shift, got dx=${result.dx}`);
});

Deno.test("computeViewportFit keeps a stable PC scale when content height changes between screens", () => {
  // On PC the hidden title screen stays in the grid stack, so a small font or
  // measurement difference in the game-over stack must not change the scale
  // (which would resize the whole content column horizontally).
  const base = {
    availW: 1152,
    vh: 1032,
    baseTop: 12,
    contentLeft: 712,
    contentWidth: 496,
    appLeft: 384,
    appWidth: 1152,
    appTop: 12,
    naturalW: 496,
    visibleOffset: 800,
    padBottom: 24,
    footerH: 46,
    footerTop: 978,
  };
  const playing = computeViewportFit({
    ...base,
    naturalH: 886,
    resultShown: false,
  });
  const result = computeViewportFit({
    ...base,
    naturalH: 872,
    resultShown: true,
    baselineScale: playing.scale,
  });
  assertEquals(result.scale, playing.scale);
  assertEquals(result.dx, 0);
});

Deno.test("computeViewportFit still clamps baselineScale to widthCap", () => {
  const result = computeViewportFit({
    availW: 296,
    vh: 700,
    baseTop: 12,
    contentLeft: 12,
    contentWidth: 296,
    appLeft: 12,
    appWidth: 296,
    appTop: 12,
    naturalW: 340,
    naturalH: 860,
    visibleOffset: 780,
    padBottom: 24,
    footerH: 70,
    footerTop: 614,
    resultShown: true,
    baselineScale: 2,
  });
  assert(result.scale <= 296 / 340);
});
