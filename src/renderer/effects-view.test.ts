import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { Rational } from "../rational.ts";
import { Quadratic } from "../quadratic.ts";
import { num, op } from "../piece.ts";
import {
  advanceEffects,
  createEffects,
  type EffectsState,
  spawnClearEffects,
} from "./effects.ts";
import {
  drawEffects,
  type EffectGraphics,
  type EffectTextNode,
  NEGATIVE_COLOR,
  POSITIVE_COLOR,
} from "./effects-view.ts";

class StubGraphics implements EffectGraphics {
  calls: string[] = [];
  clear(): void {
    this.calls.push("clear");
  }
  lineStyle(width: number, color: number, alpha = 1): void {
    this.calls.push(`line:${width}:${color}:${alpha.toFixed(2)}`);
  }
  // Called through setLineStyle's typed adapter (as object).
  beginFill(color: number, alpha = 1): void {
    this.calls.push(`fill:${color}:${alpha.toFixed(2)}`);
  }
  endFill(): void {
    this.calls.push("endFill");
  }
  drawRoundedRect(x: number, y: number, w: number, h: number, r: number): void {
    this.calls.push(
      `round:${x.toFixed(1)}:${y.toFixed(1)}:${w.toFixed(1)}:${h.toFixed(1)}:${
        r.toFixed(1)
      }`,
    );
  }
  drawRect(x: number, y: number, w: number, h: number): void {
    this.calls.push(
      `rect:${x.toFixed(1)}:${y.toFixed(1)}:${w.toFixed(1)}:${h.toFixed(1)}`,
    );
  }
  drawCircle(x: number, y: number, radius: number): void {
    this.calls.push(
      `circle:${x.toFixed(1)}:${y.toFixed(1)}:${radius.toFixed(1)}`,
    );
  }
}

class StubText implements EffectTextNode {
  text = "";
  alpha = 1;
  visible = true;
  x = 0;
  y = 0;
  style = { fontSize: 12, fill: 0xffffff as number | string };
  scale = {
    x: 1,
    y: 1,
    set(x: number, y: number) {
      this.x = x;
      this.y = y;
    },
  };
}

function makePools() {
  const ghostTexts: StubText[] = [];
  const popupTexts: StubText[] = [];
  const createGhost = (): EffectTextNode => new StubText();
  const createPopup = (): EffectTextNode => new StubText();
  return { ghostTexts, popupTexts, createGhost, createPopup };
}

const cells = [
  { x: 0, y: 9, block: num(1) },
  { x: 1, y: 9, block: op("+") },
  { x: 2, y: 9, block: num(3) },
];

function spawned(delta: Quadratic): EffectsState {
  let i = 0;
  return spawnClearEffects(createEffects(), cells, delta, 40, {
    boardWidth: 320,
    rng: () => {
      i = (i + 1) % 11;
      return i / 11;
    },
  });
}

Deno.test("drawEffects draws ghosts, ring, particles and popup text", () => {
  const g = new StubGraphics();
  const pools = makePools();
  drawEffects(
    g,
    spawned(Quadratic.fromRational(Rational.of(4))),
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );

  assertEquals(g.calls[0], "clear");
  assert(g.calls.some((c) => c.startsWith("round:")));
  assert(g.calls.some((c) => c.startsWith("rect:")));
  assert(g.calls.some((c) => c.startsWith("circle:")));
  assertEquals(pools.ghostTexts.length, 3);
  assertEquals(pools.ghostTexts.map((t) => t.text), ["1", "+", "3"]);
  assertEquals(pools.popupTexts.length, 1);
  assertEquals(pools.popupTexts[0].text, "+4");
  assertEquals(pools.popupTexts[0].style.fill, POSITIVE_COLOR);
});

Deno.test("drawEffects uses negative popup color for negative score delta", () => {
  const g = new StubGraphics();
  const pools = makePools();
  drawEffects(
    g,
    spawned(Quadratic.fromRational(Rational.of(-2))),
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );
  assertEquals(pools.popupTexts[0].text, "−2");
  assertEquals(pools.popupTexts[0].style.fill, NEGATIVE_COLOR);
});

Deno.test("drawEffects reuses text pools and hides unused nodes", () => {
  const g = new StubGraphics();
  const pools = makePools();
  drawEffects(
    g,
    spawned(Quadratic.fromRational(Rational.of(4))),
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );
  assertEquals(pools.ghostTexts.length, 3);
  assertEquals(pools.popupTexts.length, 1);

  drawEffects(
    g,
    createEffects(),
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );
  assertEquals(pools.ghostTexts.length, 3);
  assertEquals(pools.popupTexts.length, 1);
  assertEquals(pools.ghostTexts.every((t) => !t.visible), true);
  assertEquals(pools.popupTexts.every((t) => !t.visible), true);
});

Deno.test("drawEffects leaves no ghost or popup behind after effects expire", () => {
  const g = new StubGraphics();
  const pools = makePools();
  let state = spawned(Quadratic.fromRational(Rational.of(4)));
  drawEffects(
    g,
    state,
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );
  assertEquals(pools.ghostTexts.length, 3);
  assertEquals(pools.popupTexts.length, 1);

  for (let i = 0; i < 40; i++) state = advanceEffects(state, 50);
  g.calls.length = 0;
  drawEffects(
    g,
    state,
    pools.ghostTexts,
    pools.popupTexts,
    pools.createGhost,
    pools.createPopup,
  );
  assertEquals(g.calls.filter((c) => /^(round|rect|circle):/.test(c)), []);
  assertEquals(pools.ghostTexts.every((t) => !t.visible), true);
  assertEquals(pools.popupTexts.every((t) => !t.visible), true);
});
