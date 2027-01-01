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
  easeOutCubic,
  formatScoreDelta,
  GHOST_DURATION_MS,
  ghostAlpha,
  ghostPhase,
  ghostScale,
  MAX_FRAME_MS,
  MAX_PARTICLES,
  particleAlpha,
  particlePhase,
  POPUP_DURATION_MS,
  popupAlpha,
  popupPhase,
  popupRise,
  popupScale,
  ringAlpha,
  ringPhase,
  ringRadius,
  spawnClearEffects,
} from "./effects.ts";
import { NEGATIVE_COLOR, POSITIVE_COLOR } from "./effects-view.ts";

function seqRng(): () => number {
  let i = 0;
  return () => {
    i = (i + 1) % 17;
    return i / 17;
  };
}

const cells = [
  { x: 0, y: 9, block: num(1) },
  { x: 1, y: 9, block: op("+") },
  { x: 2, y: 9, block: num(3) },
];

Deno.test("formatScoreDelta shows exact signed score", () => {
  assertEquals(formatScoreDelta(Quadratic.fromRational(Rational.of(42))), "+42");
  assertEquals(formatScoreDelta(Quadratic.fromRational(Rational.of(1, 3))), "+1/3");
  assertEquals(formatScoreDelta(Quadratic.fromRational(Rational.of(-4))), "−4");
  assertEquals(formatScoreDelta(Quadratic.fromRational(Rational.of(-1, 3))), "−1/3");
  assertEquals(formatScoreDelta(Quadratic.zero()), "0");
});

Deno.test("spawnClearEffects creates ghosts, particles, ring and score popup", () => {
  const state = spawnClearEffects(createEffects(), cells, Quadratic.fromRational(Rational.of(4)), 40, {
    boardWidth: 320,
    rng: seqRng(),
  });
  assertEquals(state.ghosts.length, cells.length);
  assertEquals(
    state.ghosts.map((g) => [g.x, g.y, g.w, g.h]),
    [[0, 360, 39, 39], [40, 360, 39, 39], [80, 360, 39, 39]],
  );
  assertEquals(state.ghosts.map((g) => g.label), ["1", "+", "3"]);
  assertEquals(state.ghosts[0].duration, GHOST_DURATION_MS);
  assert(state.particles.length > 0);
  assertEquals(state.rings.length, 1);
  assertEquals(state.rings[0].color, POSITIVE_COLOR);
  assertEquals(state.popups.length, 1);
  assertEquals(state.popups[0].text, "+4");
  assertEquals(state.popups[0].positive, true);
  assertEquals(state.popups[0].duration, POPUP_DURATION_MS);
  // center of the 3 cells, clamped inside the board
  assert(state.popups[0].x > 0 && state.popups[0].x < 320);
  assert(state.popups[0].y > 0 && state.popups[0].y < 400);
});

Deno.test("spawnClearEffects colors negative popups and rings differently", () => {
  const state = spawnClearEffects(
    createEffects(),
    cells,
    Quadratic.fromRational(Rational.of(-1, 3)),
    40,
    { rng: seqRng() },
  );
  assertEquals(state.popups[0].text, "−1/3");
  assertEquals(state.popups[0].positive, false);
  assertEquals(state.rings[0].color, NEGATIVE_COLOR);
});

Deno.test("spawnClearEffects is deterministic for a given rng", () => {
  const a = spawnClearEffects(createEffects(), cells, Quadratic.fromRational(Rational.of(7)), 40, {
    rng: seqRng(),
  });
  const b = spawnClearEffects(createEffects(), cells, Quadratic.fromRational(Rational.of(7)), 40, {
    rng: seqRng(),
  });
  assertEquals(a, b);
});

Deno.test("spawnClearEffects caps particles to keep long sessions cheap", () => {
  let state = createEffects();
  for (let i = 0; i < 40; i++) {
    state = spawnClearEffects(
      state,
      cells,
      Quadratic.fromRational(Rational.of(i + 1)),
      40,
      { rng: seqRng() },
    );
  }
  assert(state.particles.length <= MAX_PARTICLES);
  assertEquals(state.popups.length, 40);
});

Deno.test("spawnClearEffects suppresses particles and shortens timing for reduced motion", () => {
  const state = spawnClearEffects(
    createEffects(),
    cells,
    Quadratic.fromRational(Rational.of(9)),
    40,
    { rng: seqRng(), reducedMotion: true },
  );
  assertEquals(state.particles.length, 0);
  assertEquals(state.rings.length, 0);
  assert(state.ghosts[0].duration < GHOST_DURATION_MS);
  assert(state.popups[0].duration < POPUP_DURATION_MS);
});

Deno.test("advanceEffects ages and expires effects while clamping huge frame gaps", () => {
  const spawned = spawnClearEffects(
    createEffects(),
    cells,
    Quadratic.fromRational(Rational.of(4)),
    40,
    { rng: seqRng() },
  );
  const afterSpike = advanceEffects(spawned, 10000);
  assertEquals(afterSpike.ghosts[0].age, MAX_FRAME_MS);
  assert(afterSpike.ghosts.length === spawned.ghosts.length);
  const firstParticle = spawned.particles[0];
  assert(afterSpike.particles[0].x !== firstParticle.x);

  let state = spawned;
  for (let i = 0; i < 40; i++) state = advanceEffects(state, 50);
  assertEquals(state.ghosts.length, 0);
  assertEquals(state.particles.length, 0);
  assertEquals(state.rings.length, 0);
  assertEquals(state.popups.length, 0);
  // empty state stays identical so the renderer can skip redraws
  assertEquals(advanceEffects(state, 16), state);
});

Deno.test("phase/alpha/scale helpers stay within 0..1 progress bounds", () => {
  assertEquals(easeOutCubic(0), 0);
  assertEquals(easeOutCubic(1), 1);
  assertEquals(ghostPhase({ age: -10, duration: 100 } as never), 0);
  assertEquals(ghostPhase({ age: 50, duration: 100 } as never), 0.5);
  assertEquals(ghostPhase({ age: 200, duration: 100 } as never), 1);
  assertEquals(ghostAlpha(0), 1);
  assertEquals(ghostAlpha(1), 0);
  assertEquals(ghostScale(0), 1);
  assert(ghostScale(1) < 0.5);
  assertEquals(particlePhase({ age: 25, duration: 50 } as never), 0.5);
  assertEquals(particleAlpha(0), 1);
  assertEquals(particleAlpha(1), 0);
  assertEquals(popupPhase({ age: 25, duration: 50 } as never), 0.5);
  assertEquals(popupAlpha(0), 1);
  assertEquals(popupAlpha(1), 0);
  assertEquals(popupRise(0), 0);
  assert(popupRise(1) < 0);
  assert(popupScale(0) < popupScale(0.5));
  assertEquals(ringPhase({ age: 50, duration: 100 } as never), 0.5);
  assertEquals(ringAlpha(1), 0);
  assert(ringRadius(1, 40) > ringRadius(0, 40));
});

Deno.test("formatScoreDelta formats Q(sqrt(2)) compound and negative deltas unambiguously", () => {
  assertEquals(formatScoreDelta(Quadratic.sqrt2Times(Rational.of(4))), "+4√2");
  assertEquals(formatScoreDelta(Quadratic.sqrt2Times(Rational.of(-1))), "−√2");
  assertEquals(formatScoreDelta(Quadratic.sqrt2Times(Rational.of(1, 3))), "+(1/3)√2");
  assertEquals(formatScoreDelta(Quadratic.of(Rational.of(3), Rational.of(4))), "+(3+4√2)");
  assertEquals(formatScoreDelta(Quadratic.of(Rational.of(1), Rational.of(-1))), "−(√2-1)");
  assertEquals(formatScoreDelta(Quadratic.of(Rational.of(3), Rational.of(-4))), "−(4√2-3)");
});
