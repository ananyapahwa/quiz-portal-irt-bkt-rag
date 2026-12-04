/**
 * Scripted scenario for the knowledge-graph simulation: two students take the
 * same Electricity quiz, both get the same Ohm's Law question wrong, and the
 * graph explains that mistake differently for each of them.
 *
 * Questions are real calibrated items from the portal bank (simGraph.json).
 * The answer patterns are scripted for the demo — they are not recorded
 * student data.
 */
import type { Answer, GraphData, Item } from './engine';

export interface StudentScript {
  id: 'A' | 'B';
  name: string;
  tagline: string;
  theta0: number;
  se0: number;
  attempts: { label: string; answers: Answer[] }[];
}

/** One planned question: concept + the bank item with the closest difficulty. */
interface Slot { concept: string; b: number }

function pick(data: GraphData, s: Slot): Item {
  const items = data.items[s.concept];
  if (!items?.length) throw new Error(`no calibrated items for ${s.concept}`);
  return [...items].sort((x, y) => Math.abs(x.b - s.b) - Math.abs(y.b - s.b))[0];
}

// Quiz 1 — the same 10 questions for both students, in curriculum order.
const QUIZ1: Slot[] = [
  { concept: 'E01', b: -0.84 }, // Electric Charge
  { concept: 'E02', b: -0.72 }, // Electric Current
  { concept: 'E02', b: 0.13 },
  { concept: 'E08', b: 0.25 }, // Potential Difference
  { concept: 'E08', b: 0.51 },
  { concept: 'E13', b: -0.02 }, // Ohm's Law  ← both get this wrong
  { concept: 'E13', b: 0.19 },
  { concept: 'E14', b: -1.01 }, // Resistance
  { concept: 'E25', b: -0.61 }, // Series combination
  { concept: 'E29', b: -0.03 }, // Parallel combination
];

// Quiz 2 — each student follows their own learning path.
const QUIZ2_A: Slot[] = [
  { concept: 'E08', b: -1.14 },
  { concept: 'E08', b: 0.51 },
  { concept: 'E02', b: 0.45 },
  { concept: 'E13', b: -0.27 },
  { concept: 'E13', b: 0.29 },
  { concept: 'E25', b: -0.32 },
];
const QUIZ2_B: Slot[] = [
  { concept: 'E13', b: -0.27 },
  { concept: 'E13', b: 0.29 },
  { concept: 'E19', b: 0.55 },
  { concept: 'E40', b: 0.47 },
  { concept: 'E40', b: 0.94 },
  { concept: 'E29', b: 0.55 },
];

const build = (data: GraphData, slots: Slot[], pattern: string, rts: number[]): Answer[] =>
  slots.map((s, i) => ({ concept: s.concept, item: pick(data, s), correct: pattern[i] === '1', rtMs: rts[i] ?? 30000 }));

export const KEY_QUESTION = 5; // index in quiz 1 of the shared Ohm's Law mistake

export function buildScenario(data: GraphData): StudentScript[] {
  return [
    {
      id: 'A', name: 'Student A', tagline: 'Gap in a foundation', theta0: -0.4, se0: 0.45,
      attempts: [
        { label: 'Quiz 1', answers: build(data, QUIZ1, '1100000100', [32e3, 41e3, 55e3, 61e3, 70e3, 66e3, 58e3, 24e3, 47e3, 52e3]) },
        { label: 'Quiz 2', answers: build(data, QUIZ2_A, '111111', [20e3, 48e3, 44e3, 30e3, 51e3, 39e3]) },
      ],
    },
    {
      id: 'B', name: 'Student B', tagline: 'Solid foundations, one slip', theta0: 0.9, se0: 0.45,
      attempts: [
        { label: 'Quiz 1', answers: build(data, QUIZ1, '1111101111', [18e3, 21e3, 33e3, 36e3, 41e3, 27e3, 40e3, 12e3, 29e3, 35e3]) },
        { label: 'Quiz 2', answers: build(data, QUIZ2_B, '111111', [22e3, 31e3, 45e3, 37e3, 58e3, 49e3]) },
      ],
    },
  ];
}
