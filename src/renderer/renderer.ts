import * as PIXI from "https://cdn.jsdelivr.net/npm/pixi.js-legacy@7.4.0/dist/pixi-legacy.mjs";
import type { Block } from "../piece.ts";
import type { Rational } from "../rational.ts";
import { spawnColumn } from "../spawn.ts";
import { canvasCellSize, paintList } from "./layout.ts";
import {
  FILL_DEAD_LIGHTNESS,
  FILL_DEAD_SATURATION,
  FILL_LIGHTNESS,
  FILL_SATURATION,
  hslToRgbInt,
} from "./fill.ts";
import { appTicker, setLineStyle, setXy } from "./pixi-surface.ts";
import { disposeChildren, type PoolNode, syncPool } from "./labels.ts";
import {
  advanceEffects,
  type ClearedCell,
  createEffects,
  type EffectsState,
  spawnClearEffects,
} from "./effects.ts";
import { drawEffects, type EffectTextNode } from "./effects-view.ts";

/** Rows reserved for spawn (vertical pair at y=0,1). Blocks stuck above the danger line risk game over. */
const SPAWN_ROWS = 2;
const DANGER_LINE_ROW = 1;

export type TickerFn = () => void;

/** Minimal board surface the renderer needs (Game implements this). */
export type RenderBoard = {
  getGrid(): import("../board.ts").Cell[][];
  isDeadCell(x: number, y: number): boolean;
};

/**
 * Create a PIXI application, preferring the auto-detected renderer but falling
 * back to the canvas renderer when auto-detection throws (e.g. Vivaldi).
 *
 * The optional `create` factory makes the fallback behaviour testable without a
 * real PIXI/browser environment.
 */
export function createPixiApplication(
  options: { [key: string]: unknown },
  create: (options: { [key: string]: unknown }) => unknown = (options) =>
    new PIXI.Application(options as never),
): unknown {
  try {
    return create(options);
  } catch {
    return create({ ...options, forceCanvas: true });
  }
}

export class Renderer {
  private readonly app: InstanceType<typeof PIXI.Application>;
  private cellSize: number;
  private guides: InstanceType<typeof PIXI.Graphics>;
  private graphics: InstanceType<typeof PIXI.Graphics>;
  private labels: InstanceType<typeof PIXI.Container>;
  private texts: InstanceType<typeof PIXI.Text>[] = [];
  private fxGraphics: InstanceType<typeof PIXI.Graphics>;
  private fxGhostLabels: InstanceType<typeof PIXI.Container>;
  private fxPopups: InstanceType<typeof PIXI.Container>;
  private ghostTexts: EffectTextNode[] = [];
  private popupTexts: EffectTextNode[] = [];
  private effects: EffectsState = createEffects();
  private fxTicker: TickerFn;
  private lastBoard: RenderBoard | null = null;
  private lastActive: { x: number; y: number; block: Block }[] = [];

  constructor(private width: number, private height: number) {
    this.cellSize = canvasCellSize(this.width, this.height);
    const appOptions = {
      width: this.cellSize * this.width,
      height: this.cellSize * this.height,
      backgroundColor: 0x1a222c,
      antialias: true,
      preserveDrawingBuffer: true,
    };
    // Some browsers (e.g. Vivaldi) fail auto-detection of a renderer even when
    // WebGL appears available. Try the normal auto-detect first and fall back to
    // the canvas renderer if it throws, so the game stays playable instead of
    // raising "Unable to auto-detect a suitable renderer."
    this.app = createPixiApplication(appOptions) as InstanceType<
      typeof PIXI.Application
    >;
    this.guides = new PIXI.Graphics();
    this.graphics = new PIXI.Graphics();
    this.labels = new PIXI.Container();
    this.fxGraphics = new PIXI.Graphics();
    this.fxGhostLabels = new PIXI.Container();
    this.fxPopups = new PIXI.Container();
    this.app.stage.addChild(this.guides);
    this.app.stage.addChild(this.graphics);
    this.app.stage.addChild(this.labels);
    this.app.stage.addChild(this.fxGraphics);
    this.app.stage.addChild(this.fxGhostLabels);
    this.app.stage.addChild(this.fxPopups);
    this.drawGuides();
    // Effects animate on their own clock so they keep playing even when the
    // game loop is paused (tutorial) or has stopped (game over).
    this.fxTicker = () => {
      const next = advanceEffects(this.effects, this.deltaMS);
      if (next === this.effects) return;
      this.effects = next;
      this.paintEffects();
    };
    appTicker(this.app).add(this.fxTicker);
  }

  private createFxText(strokeWidth: number): EffectTextNode {
    const text = new PIXI.Text(
      "",
      {
        fontFamily: "system-ui, sans-serif",
        fontSize: 16,
        fontWeight: "800",
        fill: 0xffffff,
        align: "center",
        stroke: 0x0f172a,
        strokeThickness: strokeWidth,
      },
      undefined as unknown as HTMLCanvasElement,
    );
    text.anchor.set(0.5);
    return text as unknown as EffectTextNode;
  }

  private createGhostText = (): EffectTextNode => {
    const text = this.createFxText(2);
    this.fxGhostLabels.addChild(
      text as unknown as InstanceType<typeof PIXI.Text>,
    );
    return text;
  };

  private createPopupText = (): EffectTextNode => {
    const text = this.createFxText(4);
    text.alpha = 1;
    this.fxPopups.addChild(text as unknown as InstanceType<typeof PIXI.Text>);
    return text;
  };

  private paintEffects(): void {
    drawEffects(
      this.fxGraphics,
      this.effects,
      this.ghostTexts,
      this.popupTexts,
      this.createGhostText,
      this.createPopupText,
    );
  }

  /** Spawn disappearance / particle / score popup effects for a formula clear. */
  triggerClearEffect(
    cells: ClearedCell[],
    scoreRational: Rational,
    reducedMotion = false,
  ): void {
    this.effects = spawnClearEffects(
      this.effects,
      cells,
      scoreRational,
      this.cellSize,
      { boardWidth: this.width * this.cellSize, reducedMotion },
    );
    this.paintEffects();
  }

  /** Drop all in-flight effects (new game / result snapshot). */
  clearEffects(): void {
    this.effects = createEffects();
    this.paintEffects();
  }

  /** Danger line + spawn frame (static; redrawn if cellSize ever changes). */
  private drawGuides(): void {
    const cs = this.cellSize;
    const w = this.width * cs;
    const g = this.guides;
    g.clear();

    const sx = spawnColumn(this.width) * cs;
    const sy = 0;
    const sw = cs;
    const sh = SPAWN_ROWS * cs;
    setLineStyle(g, 2, 0x5ec8ff, 0.85);
    g.beginFill(0x5ec8ff, 0.08);
    g.drawRoundedRect(sx + 1, sy + 1, sw - 2, sh - 2, 4);
    g.endFill();

    const ly = DANGER_LINE_ROW * cs;
    setLineStyle(g, 2, 0xff5a5a, 0.9);
    const dash = 8;
    const gap = 6;
    let x = 0;
    while (x < w) {
      const x2 = Math.min(x + dash, w);
      g.moveTo(x, ly);
      g.lineTo(x2, ly);
      x += dash + gap;
    }
  }

  attachTo(elementId: string) {
    const container = document.getElementById(elementId);
    if (container) container.appendChild(this.app.view as HTMLCanvasElement);
    else console.warn(`Renderer: element #${elementId} not found`);
  }

  addTicker(fn: TickerFn): void {
    appTicker(this.app).add(fn);
  }

  removeTicker(fn: TickerFn): void {
    appTicker(this.app).remove(fn);
  }

  /** Resize the board to fit within maxW x maxH while keeping aspect ratio. */
  fit(maxW: number, maxH: number): void {
    const next = canvasCellSize(this.width, this.height, maxW, maxH);
    if (next === this.cellSize) return;
    this.cellSize = next;
    this.app.renderer.resize(
      this.cellSize * this.width,
      this.cellSize * this.height,
    );
    this.drawGuides();
  }

  /** Milliseconds since last ticker frame (PIXI ticker). */
  get deltaMS(): number {
    return appTicker(this.app).deltaMS;
  }

  /** Detach canvas from DOM and destroy the PIXI application. */
  destroy(): void {
    appTicker(this.app).remove(this.fxTicker);
    disposeChildren(this.labels);
    disposeChildren(this.fxGhostLabels);
    disposeChildren(this.fxPopups);
    this.texts = [];
    this.ghostTexts = [];
    this.popupTexts = [];
    this.effects = createEffects();
    const view = this.app.view as HTMLElement | null;
    view?.parentElement?.removeChild(view);
    this.app.destroy(true);
  }

  /**
   * Capture the current board view as a PNG data URL (result thumbnail).
   * Renders at a higher internal resolution when `maxWidth` exceeds the
   * current canvas width so the exported image stays crisp (e.g. 640x800).
   * Returns null if the canvas is unavailable or tainted.
   */
  snapshotDataURL(maxWidth = 160): string | null {
    const srcView = this.app.view as HTMLCanvasElement;
    if (!srcView || srcView.width < 1) return null;

    const targetCell = Math.max(1, Math.floor(maxWidth / this.width));
    const prevCell = this.cellSize;
    const needsUpscale = targetCell > prevCell;
    const board = this.lastBoard;
    const active = this.lastActive;

    if (needsUpscale) {
      this.cellSize = targetCell;
      this.app.renderer.resize(this.cellSize * this.width, this.cellSize * this.height);
      this.drawGuides();
      if (board) {
        // Render with sizes matching the upscale cell size.
        this.render(board, active);
      } else {
        this.app.renderer.render(this.app.stage);
      }
    } else {
      this.app.renderer.render(this.app.stage);
    }

    const src = this.app.view as HTMLCanvasElement;
    if (!src || src.width < 1) {
      if (needsUpscale) {
        this.cellSize = prevCell;
        this.app.renderer.resize(this.cellSize * this.width, this.cellSize * this.height);
        this.drawGuides();
        if (board) this.render(board, active);
      }
      return null;
    }

    const scale = Math.min(1, maxWidth / src.width);
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext("2d");
    if (!ctx) {
      if (needsUpscale) {
        this.cellSize = prevCell;
        this.app.renderer.resize(this.cellSize * this.width, this.cellSize * this.height);
        this.drawGuides();
        if (board) this.render(board, active);
      }
      return null;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, w, h);

    let dataUrl: string | null = null;
    try {
      dataUrl = tmp.toDataURL("image/png");
    } catch {
      dataUrl = null;
    }

    if (needsUpscale) {
      this.cellSize = prevCell;
      this.app.renderer.resize(this.cellSize * this.width, this.cellSize * this.height);
      this.drawGuides();
      if (board) this.render(board, active);
      else this.app.renderer.render(this.app.stage);
    }

    return dataUrl;
  }

  render(
    board: RenderBoard,
    active: { x: number; y: number; block: Block }[] = [],
  ) {
    this.lastBoard = board;
    this.lastActive = active;
    this.graphics.clear();
    const fontSize = Math.max(12, Math.floor(this.cellSize * 0.45));
    const grid = board.getGrid();
    const isDead = (x: number, y: number) => board.isDeadCell(x, y);
    const rects = paintList(grid, this.cellSize, active, isDead);
    this.texts = syncPool(
      this.texts as unknown as PoolNode[],
      rects.length,
      () => {
        const text = new PIXI.Text(
          "",
          {
            fontFamily: "system-ui, sans-serif",
            fontSize,
            fontWeight: "700",
            fill: 0xffffff,
            align: "center",
          },
          undefined as unknown as HTMLCanvasElement,
        );
        text.anchor.set(0.5);
        this.labels.addChild(text);
        return text as unknown as PoolNode;
      },
    ) as unknown as InstanceType<typeof PIXI.Text>[];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const lightness = r.dead ? FILL_DEAD_LIGHTNESS : FILL_LIGHTNESS;
      const saturation = r.dead ? FILL_DEAD_SATURATION : FILL_SATURATION;
      this.graphics.beginFill(hslToRgbInt(r.hue, saturation, lightness), 1);
      this.graphics.drawRoundedRect(r.x, r.y, r.w, r.h, 4);
      this.graphics.endFill();
      const text = this.texts[i];
      text.text = r.label;
      text.style.fontSize = fontSize;
      text.style.fill = r.dead ? 0x888888 : 0xffffff;
      setXy(text, r.x + r.w / 2, r.y + r.h / 2);
    }
    this.paintEffects();
  }
}
