/**
 * Pure simulation for block-clear effects (PIXI-independent).
 * Ghost blocks shrink/flash where cells vanished, sparks burst outward,
 * a shockwave ring expands, and an exact signed score delta floats upward.
 */
import type { Block } from "../piece.ts";
import { Quadratic } from "../quadratic.ts";
import { Rational } from "../rational.ts";
import { hslToRgbInt } from "./fill.ts";
import { blockHue, blockLabel } from "./layout.ts";

export type ClearedCell = { x: number; y: number; block: Block };

export type GhostCell = {
  x: number;
  y: number;
  w: number;
  h: number;
  hue: number;
  label: string;
  age: number;
  duration: number;
};

export type SparkParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  age: number;
  duration: number;
};

export type FlashRing = {
  x: number;
  y: number;
  color: number;
  cellSize: number;
  age: number;
  duration: number;
};

export type ScorePopup = {
  x: number;
  y: number;
  text: string;
  positive: boolean;
  fontSize: number;
  age: number;
  duration: number;
};

export type EffectsState = {
  ghosts: GhostCell[];
  particles: SparkParticle[];
  rings: FlashRing[];
  popups: ScorePopup[];
};

export const GHOST_DURATION_MS = 280;
export const PARTICLE_DURATION_MS = 540;
export const RING_DURATION_MS = 320;
export const POPUP_DURATION_MS = 900;
export const REDUCED_GHOST_DURATION_MS = 120;
export const REDUCED_POPUP_DURATION_MS = 400;
export const MAX_FRAME_MS = 50;
export const MAX_PARTICLES = 240;
export const PARTICLES_PER_CELL = 6;
export const POPUP_RISE_PX = 34;
const GRAVITY_PX_S2 = 520;

export type SpawnOptions = {
  /** Board width in pixels, used to keep the score popup inside the canvas. */
  boardWidth?: number;
  reducedMotion?: boolean;
  rng?: () => number;
};

/**
 * Exact signed score delta for the popup (e.g. "+42", "−1/3", "+4√2", "+(3+4√2)", "−(√2-1)").
 */
export function formatScoreDelta(delta: Quadratic): string {
  if (delta.isZero()) return "0";
  if (!delta.isFinite()) return delta.toFractionString();
  const negative = delta.isNegative();
  const q = negative ? delta.neg() : delta; // q > 0
  let body: string;
  if (q.b.isZero()) {
    body = q.a.toFractionString();
  } else if (q.a.isZero()) {
    body = Quadratic.sqrt2Times(q.b).toFractionString();
  } else if (!q.a.isNegative()) {
    const absB = q.b.isNegative() ? Rational.zero().sub(q.b) : q.b;
    const sep = q.b.isNegative() ? "-" : "+";
    body = `${q.a.toFractionString()}${sep}${Quadratic.sqrt2Times(absB).toFractionString()}`;
  } else {
    // q.a < 0 and q > 0 imply q.b > 0: the magnitude is b*sqrt(2) - |a|.
    const absA = Rational.zero().sub(q.a);
    body = `${Quadratic.sqrt2Times(q.b).toFractionString()}-${absA.toFractionString()}`;
  }
  const sign = negative ? "−" : "+";
  const compound = body.includes("+") || body.includes("-");
  return compound ? `${sign}(${body})` : `${sign}${body}`;
}

export function createEffects(): EffectsState {
  return { ghosts: [], particles: [], rings: [], popups: [] };
}

export function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - (1 - u) ** 3;
}

export function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

export function ghostPhase(ghost: GhostCell): number {
  return clamp01(ghost.age / ghost.duration);
}

export function particlePhase(particle: SparkParticle): number {
  return clamp01(particle.age / particle.duration);
}

export function ringPhase(ring: FlashRing): number {
  return clamp01(ring.age / ring.duration);
}

export function popupPhase(popup: ScorePopup): number {
  return clamp01(popup.age / popup.duration);
}

export function ghostAlpha(t: number): number {
  return (1 - clamp01(t)) ** 1.5;
}

export function ghostScale(t: number): number {
  return 1 - 0.65 * easeOutCubic(t);
}

export function particleAlpha(t: number): number {
  return 1 - clamp01(t);
}

export function ringAlpha(t: number): number {
  const u = clamp01(t);
  return (1 - u) * 0.8;
}

export function ringRadius(t: number, cellSize: number): number {
  return cellSize * (0.4 + 1.5 * easeOutCubic(t));
}

export function popupAlpha(t: number): number {
  const u = clamp01(t);
  return u < 0.6 ? 1 : (1 - u) / 0.4;
}

export function popupScale(t: number): number {
  return 0.75 + 0.35 * easeOutCubic(clamp01(t) * 4);
}

export function popupRise(t: number): number {
  return -POPUP_RISE_PX * easeOutCubic(t);
}

/**
 * Append effects for one simultaneous formula clear. Returns a new state;
 * existing effect objects are preserved (not mutated).
 */
export function spawnClearEffects(
  state: EffectsState,
  cells: ClearedCell[],
  delta: Quadratic,
  cellSize: number,
  options: SpawnOptions = {},
): EffectsState {
  if (cells.length === 0) return state;
  const rng = options.rng ?? Math.random;
  const reduced = options.reducedMotion ?? false;
  const positive = !delta.isNegative();
  const accent = positive ? 0x9fe870 : 0xff6b81;
  const ghostDuration = reduced ? REDUCED_GHOST_DURATION_MS : GHOST_DURATION_MS;
  const popupDuration = reduced ? REDUCED_POPUP_DURATION_MS : POPUP_DURATION_MS;

  const ghosts: GhostCell[] = cells.map((c) => ({
    x: c.x * cellSize,
    y: c.y * cellSize,
    w: cellSize - 1,
    h: cellSize - 1,
    hue: blockHue(c.block),
    label: blockLabel(c.block),
    age: 0,
    duration: ghostDuration,
  }));

  const particles: SparkParticle[] = [];
  if (!reduced) {
    const room = Math.max(0, MAX_PARTICLES - state.particles.length);
    const budget = Math.min(room, cells.length * PARTICLES_PER_CELL);
    for (let i = 0; i < budget; i++) {
      const c = cells[Math.floor(i / PARTICLES_PER_CELL)];
      const angle = rng() * Math.PI * 2;
      const speed = cellSize * (0.9 + rng() * 2.4);
      const hue = blockHue(c.block);
      particles.push({
        x: (c.x + 0.5) * cellSize,
        y: (c.y + 0.5) * cellSize,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - cellSize * 0.8,
        size: Math.max(2, cellSize * (0.09 + rng() * 0.1)),
        color: rng() < 0.35 ? accent : hslToRgbInt(hue, 95, 72),
        age: 0,
        duration: PARTICLE_DURATION_MS * (0.7 + rng() * 0.6),
      });
    }
  }

  const centerX = cells.reduce((s, c) => s + (c.x + 0.5) * cellSize, 0) /
    cells.length;
  const centerY = cells.reduce((s, c) => s + (c.y + 0.5) * cellSize, 0) /
    cells.length;
  const fontSize = Math.max(14, Math.round(cellSize * 0.55));
  const margin = 48;
  const maxX = options.boardWidth !== undefined
    ? Math.max(margin, options.boardWidth - margin)
    : centerX;
  const popupX = Math.min(maxX, Math.max(margin, centerX));
  const popupY = Math.max(fontSize, centerY);

  return {
    ghosts: [...state.ghosts, ...ghosts],
    particles: [...state.particles, ...particles],
    rings: reduced ? state.rings : [
      ...state.rings,
      {
        x: centerX,
        y: centerY,
        color: accent,
        cellSize,
        age: 0,
        duration: RING_DURATION_MS,
      },
    ],
    popups: [
      ...state.popups,
      {
        x: popupX,
        y: popupY,
        text: formatScoreDelta(delta),
        positive,
        fontSize,
        age: 0,
        duration: popupDuration,
      },
    ],
  };
}

/** Advance all active effects by one frame; returns the same state when idle. */
export function advanceEffects(
  state: EffectsState,
  deltaMS: number,
): EffectsState {
  if (
    state.ghosts.length === 0 && state.particles.length === 0 &&
    state.rings.length === 0 && state.popups.length === 0
  ) {
    return state;
  }
  const dt = Math.max(0, Math.min(deltaMS, MAX_FRAME_MS));
  const dtSec = dt / 1000;
  const damping = 1 - Math.min(0.3, dtSec * 1.2);

  const ghosts = state.ghosts
    .map((g) => ({ ...g, age: g.age + dt }))
    .filter((g) => g.age < g.duration);
  const particles = state.particles
    .map((p) => ({
      ...p,
      x: p.x + p.vx * dtSec,
      y: p.y + p.vy * dtSec,
      vx: p.vx * damping,
      vy: (p.vy + GRAVITY_PX_S2 * dtSec) * damping,
      age: p.age + dt,
    }))
    .filter((p) => p.age < p.duration);
  const rings = state.rings
    .map((r) => ({ ...r, age: r.age + dt }))
    .filter((r) => r.age < r.duration);
  const popups = state.popups
    .map((p) => ({ ...p, age: p.age + dt }))
    .filter((p) => p.age < p.duration);

  return { ghosts, particles, rings, popups };
}
