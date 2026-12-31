import type { LevelDesign } from "../level-design.ts";

/** Baseline level design (effective from 2020-01-05 JST, Sunday). */
export const DESIGNS: readonly LevelDesign[] = [
  {
    level: 0,
    scoreThreshold: 0,
    digits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: false, divisionByZero: false },
  },
  {
    level: 1,
    scoreThreshold: 0,
    digits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: false, divisionByZero: false },
  },
  {
    level: 2,
    scoreThreshold: 10,
    digits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+", "-"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: true, divisionByZero: false },
  },
  {
    level: 3,
    scoreThreshold: 50,
    digits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+", "-", "*"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: true, divisionByZero: false },
  },
  {
    level: 4,
    scoreThreshold: 250,
    digits: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+", "-", "*", "/"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: true, divisionByZero: false },
  },
  {
    level: 5,
    scoreThreshold: 1000,
    digits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+", "-", "*", "/"],
    distribution: "mixed",
    forcedGameOver: { negativeScore: true, divisionByZero: true },
  },
  {
    level: 6,
    scoreThreshold: 5000,
    digits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    operators: ["+", "-", "*", "/"],
    distribution: "biased",
    forcedGameOver: { negativeScore: true, divisionByZero: true },
  },
];
