import type { LevelDesign } from "../level-design.ts";

function createLevelDesign(
  level: number,
  scoreThreshold: number,
  digits: number[],
  operators: ("+" | "-" | "*" | "/")[],
  distribution: "uniform" | "mixed" | "biased",
  forcedGameOver: { negativeScore: boolean; divisionByZero: boolean },
): LevelDesign {
  return {
    level,
    scoreThreshold,
    digits: [...digits],
    operators: [...operators],
    distribution,
    forcedGameOver,
  };
}

/** Baseline level design (effective from 2020-01-05 JST, Sunday). */
export const DESIGNS: readonly LevelDesign[] = [
  createLevelDesign(
    0,
    0,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+"],
    "mixed",
    { negativeScore: false, divisionByZero: false },
  ),
  createLevelDesign(
    1,
    0,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+"],
    "mixed",
    { negativeScore: false, divisionByZero: false },
  ),
  createLevelDesign(
    2,
    10,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    3,
    50,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    4,
    250,
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "mixed",
    { negativeScore: true, divisionByZero: false },
  ),
  createLevelDesign(
    5,
    1000,
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "mixed",
    { negativeScore: true, divisionByZero: true },
  ),
  createLevelDesign(
    6,
    5000,
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ["+", "-", "*", "/"],
    "biased",
    { negativeScore: true, divisionByZero: true },
  ),
];
