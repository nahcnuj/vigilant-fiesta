/**
 * PIXI drawing of clear effects. Display-object construction is injected so
 * the drawing logic is testable without a browser / WebGL context.
 */
import { FILL_LIGHTNESS, FILL_SATURATION, hslToRgbInt } from "./fill.ts";
import { type PoolNode, syncPool } from "./labels.ts";
import { setLineStyle, setXy } from "./pixi-surface.ts";
import {
  type EffectsState,
  ghostAlpha,
  ghostPhase,
  ghostScale,
  particleAlpha,
  particlePhase,
  popupAlpha,
  popupPhase,
  popupRise,
  popupScale,
  ringAlpha,
  ringPhase,
  ringRadius,
} from "./effects.ts";

export const POSITIVE_COLOR = 0x9fe870;
export const NEGATIVE_COLOR = 0xff6b81;

export interface EffectGraphics {
  clear(): void;
  beginFill(color: number, alpha?: number): void;
  endFill(): void;
  drawRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
  ): void;
  drawRect(x: number, y: number, w: number, h: number): void;
  drawCircle(x: number, y: number, radius: number): void;
}

export interface EffectTextNode extends PoolNode {
  text: string;
  alpha: number;
  style: { fontSize: number; fill: number | string };
  scale: { set(x: number, y: number): void };
}

export function drawEffects(
  g: EffectGraphics,
  state: EffectsState,
  ghostTextPool: EffectTextNode[],
  popupTextPool: EffectTextNode[],
  createGhostText: (index: number) => EffectTextNode,
  createPopupText: (index: number) => EffectTextNode,
): void {
  g.clear();

  const ghostTexts = syncPool(
    ghostTextPool,
    state.ghosts.length,
    createGhostText,
  );
  for (let i = 0; i < state.ghosts.length; i++) {
    const ghost = state.ghosts[i];
    const t = ghostPhase(ghost);
    const alpha = ghostAlpha(t);
    const scale = ghostScale(t);
    const w = ghost.w * scale;
    const h = ghost.h * scale;
    const cx = ghost.x + ghost.w / 2;
    const cy = ghost.y + ghost.h / 2;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const radius = 4 * scale;

    setLineStyle(g as object, 2, 0xffffff, (1 - t) * 0.75);
    g.beginFill(
      hslToRgbInt(ghost.hue, FILL_SATURATION, FILL_LIGHTNESS),
      alpha,
    );
    g.drawRoundedRect(x, y, w, h, radius);
    g.endFill();

    setLineStyle(g as object, 0, 0, 0);
    g.beginFill(0xffffff, (1 - t) * 0.6);
    g.drawRoundedRect(x, y, w, h, radius);
    g.endFill();

    const text = ghostTexts[i];
    text.text = ghost.label;
    text.alpha = alpha;
    text.style.fontSize = Math.max(10, Math.round(ghost.h * 0.45 * scale));
    text.scale.set(scale, scale);
    setXy(text, cx, cy);
  }

  setLineStyle(g, 0, 0, 0);
  for (const ring of state.rings) {
    setLineStyle(g as object, 2, ring.color, ringAlpha(ringPhase(ring)));
    g.drawCircle(ring.x, ring.y, ringRadius(ringPhase(ring), ring.cellSize));
  }

  setLineStyle(g, 0, 0, 0);
  for (const p of state.particles) {
    const t = particlePhase(p);
    const size = p.size * (1 - 0.5 * t);
    g.beginFill(p.color, particleAlpha(t));
    g.drawRect(p.x - size / 2, p.y - size / 2, size, size);
    g.endFill();
  }

  const popupTexts = syncPool(
    popupTextPool,
    state.popups.length,
    createPopupText,
  );
  for (let i = 0; i < state.popups.length; i++) {
    const p = state.popups[i];
    const t = popupPhase(p);
    const text = popupTexts[i];
    text.text = p.text;
    text.alpha = popupAlpha(t);
    text.style.fill = p.positive ? POSITIVE_COLOR : NEGATIVE_COLOR;
    text.style.fontSize = p.fontSize;
    const scale = popupScale(t);
    text.scale.set(scale, scale);
    setXy(text, p.x, p.y + popupRise(t));
  }
}
