import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { createPixiApplication } from "./renderer.ts";

Deno.test("createPixiApplication uses auto-detected renderer when construction succeeds", () => {
  const sentinel = { kind: "auto" };
  const calls: Array<Record<string, unknown>> = [];
  const result = createPixiApplication({ width: 10, height: 20 }, (options) => {
    calls.push(options);
    return sentinel;
  });
  assertEquals(result, sentinel);
  assertEquals(calls.length, 1);
  assertEquals(
    Object.prototype.hasOwnProperty.call(calls[0], "forceCanvas"),
    false,
  );
});

Deno.test("createPixiApplication falls back to canvas renderer when auto-detect throws", () => {
  const sentinel = { kind: "canvas" };
  const calls: Array<Record<string, unknown>> = [];
  const result = createPixiApplication({ width: 10, height: 20 }, (options) => {
    calls.push(options);
    if (calls.length === 1) {
      throw new Error("Unable to auto-detect a suitable renderer.");
    }
    return sentinel;
  });
  assertEquals(result, sentinel);
  assertEquals(calls.length, 2);
  assertEquals(calls[1].forceCanvas, true);
});

Deno.test("renderer.ts prefers pixi.js-legacy and guards auto-detect with try/catch", async () => {
  const text = await Deno.readTextFile(
    new URL("./renderer.ts", import.meta.url),
  );
  assertEquals(/pixi\.js-legacy/.test(text), true);
  assertEquals(/try\s*\{/.test(text), true);
  assertEquals(/forceCanvas:\s*true/.test(text), true);
  assertEquals(/as any/.test(text), false);
});

Deno.test("Renderer owns a self-driven effect layer wired to clear events", async () => {
  const text = await Deno.readTextFile(
    new URL("./renderer.ts", import.meta.url),
  );
  assert(/triggerClearEffect\(/.test(text));
  assert(/clearEffects\(/.test(text));
  assert(/advanceEffects\(this\.effects/.test(text));
  assert(/appTicker\(this\.app\)\.add\(this\.fxTicker\)/.test(text));
  assert(/appTicker\(this\.app\)\.remove\(this\.fxTicker\)/.test(text));
  assert(/disposeChildren\(this\.fxGhostLabels\)/.test(text));
  assert(/disposeChildren\(this\.fxPopups\)/.test(text));
});

Deno.test("snapshotDataURL flushes the upscaled PIXI stage before reading pixels", async () => {
  const text = await Deno.readTextFile(
    new URL("./renderer.ts", import.meta.url),
  );
  const body = text.match(
    /snapshotDataURL\(maxWidth = \d+\): string \| null \{([\s\S]*?)\n  \}/,
  )?.[1];
  assert(body, "snapshotDataURL body not found");
  const drawImageIndex = body.indexOf("ctx.drawImage(src");
  const resizeIndex = body.indexOf("this.app.renderer.resize(");
  assert(drawImageIndex > 0, "drawImage missing");
  assert(
    resizeIndex > 0 && resizeIndex < drawImageIndex,
    "upscale resize missing",
  );
  const drawStage = body.match(
    /const drawStage = \(\) => \{([\s\S]*?)\n    \};/,
  )?.[1];
  assert(drawStage, "drawStage helper missing");
  const renderBoardIndex = drawStage.indexOf("this.render(board, active)");
  const flushStageIndex = drawStage.indexOf(
    "this.app.renderer.render(this.app.stage)",
  );
  assert(renderBoardIndex >= 0, "upscaled board must be drawn before capture");
  assert(
    flushStageIndex > renderBoardIndex,
    "resized stage must be flushed after drawing the board",
  );
  assert(
    body.slice(resizeIndex, drawImageIndex).includes("drawStage()"),
    "upscaled stage must be flushed before capture",
  );
});
