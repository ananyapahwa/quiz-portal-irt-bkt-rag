/**
 * Knowledge-graph simulation engine.
 *
 * Runs in the browser so the demo never depends on the ML service being up,
 * but every rule mirrors the production code:
 *   - BKT update per concept      adaptive_service/bkt_mastery.py (update_topic_mastery)
 *                                 + bkt-engine/bkt/engine.py, mastery.py, parameters.py
 *   - θ update after an attempt   adaptive_service/evaluator.py (EAP, prior centred on current θ)
 *   - prerequisite trace          backend/src/services/learningPath.ts
 *   - tutor profile               rag-implementation/rag/tutor.py + tutor_store.py
 */

// ── Constants (same values as the Python / Node sources) ──────────────────────
export const MASTERY_THRESHOLD = 0.95; // bkt/config.py
export const PROGRESSING_CUTOFF = 0.5; // bkt_mastery.py
export const PREREQ_GAP_THRESHOLD = 0.6; // learningPath.ts, rag/config.py
export const RAG_SECURE = 0.85; // rag/config.py MASTERY_SECURE
export const RAG_WEAK = 0.4; // rag/config.py MASTERY_WEAK
const EMISSION_SPREAD = 1.0;
const EMISSION_EPS = 1e-3;
const NO_LEARNING = 1e-9;
const P_L_MIN = 0.001;
const P_L_MAX = 0.999;
const SEED_MIN = 0.05;
const SEED_MAX = 0.95;
const DEFAULT_P_T = 0.1;
const P_T_MIN = 0.01;
const P_T_MAX = 0.5;
const RT_GUESS_MS = 1500;
const IRT_SURPRISE = 0.3;
const P_G_INFLATED = 0.75;
const P_G_CLAMP_MAX = 0.45;
const DRIFT_SD = 0.3;

// ── Types ─────────────────────────────────────────────────────────────────────
export interface Item { id: string; text: string; a: number; b: number; c: number }
export interface Concept { code: string; name: string; topic: string; chapter: string }
export interface Edge { from: string; to: string } // prerequisite -> concept that needs it
export interface GraphData { concepts: Concept[]; edges: Edge[]; items: Record<string, Item[]> }

export interface Answer { concept: string; item: Item; correct: boolean; rtMs: number }

export interface StepMath {
  pBefore: number; // P(L) entering this answer (after learning, if first of attempt)
  pG: number;
  pS: number;
  flaggedGuess: boolean;
  likeKnown: number; // P(obs | known)
  likeUnknown: number; // P(obs | not known)
  pAfter: number;
  seeded: boolean; // first time this concept is assessed: P(L0) from θ
  seedValue?: number;
  learnedFrom?: number; // prior before the between-attempt learning step
  pT?: number;
}

export interface ConceptState { p: number; attempts: number; correct: number }
export type Mastery = Record<string, ConceptState>;

// ── IRT helpers ───────────────────────────────────────────────────────────────
const sigmoid = (x: number) => 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, x))));
export const p3pl = (theta: number, a: number, b: number, c: number) => c + (1 - c) * sigmoid(a * (theta - b));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** IRT cold-start prior: mean 2PL accuracy at θ with reference a = 1 (seed_p_l0_from_irt, no observations). */
export function seedPL0(theta: number, bs: number[]) {
  const implied = bs.reduce((s, b) => s + p3pl(theta, 1, b, 0), 0) / bs.length;
  return clamp(implied, SEED_MIN, SEED_MAX);
}

/** Difficulty-scaled learn rate (derive_p_t_from_difficulty). */
export function learnRate(meanB: number) {
  return clamp((DEFAULT_P_T * sigmoid(-meanB)) / 0.5, P_T_MIN, P_T_MAX);
}

export function status(p: number | null): 'MASTERED' | 'PROGRESSING' | 'NEEDS_REVISION' | 'NOT_ASSESSED' {
  if (p === null) return 'NOT_ASSESSED';
  if (p >= MASTERY_THRESHOLD) return 'MASTERED';
  if (p >= PROGRESSING_CUTOFF) return 'PROGRESSING';
  return 'NEEDS_REVISION';
}

/**
 * One attempt's BKT for every concept it touched, answer by answer.
 * Returns per-answer maths (in answer order) and the mastery after each answer.
 */
export function runAttempt(theta: number, prior: Mastery, answers: Answer[]) {
  const byConcept = new Map<string, Answer[]>();
  answers.forEach(a => byConcept.set(a.concept, [...(byConcept.get(a.concept) || []), a]));

  // Starting P(L) per concept for this attempt.
  const start = new Map<string, { p: number; seeded: boolean; seedValue?: number; learnedFrom?: number; pT?: number }>();
  for (const [code, obs] of byConcept) {
    const bs = obs.map(o => o.item.b);
    const pT = learnRate(bs.reduce((s, b) => s + b, 0) / bs.length);
    const pr = prior[code];
    if (pr) {
      const p0 = clamp(pr.p, P_L_MIN, P_L_MAX);
      start.set(code, { p: clamp(p0 + (1 - p0) * pT, P_L_MIN, P_L_MAX), seeded: false, learnedFrom: p0, pT });
    } else {
      const s = seedPL0(theta, bs);
      start.set(code, { p: s, seeded: true, seedValue: s });
    }
  }

  const state: Mastery = Object.fromEntries(Object.entries(prior).map(([k, v]) => [k, { ...v }]));
  const firstSeen = new Set<string>();
  const steps: { math: StepMath; mastery: Mastery }[] = [];

  for (const ans of answers) {
    const st = start.get(ans.concept)!;
    const first = !firstSeen.has(ans.concept);
    firstSeen.add(ans.concept);
    const cur = first
      ? { p: st.p, attempts: prior[ans.concept]?.attempts ?? 0, correct: prior[ans.concept]?.correct ?? 0 }
      : state[ans.concept];

    const { a, b, c } = ans.item;
    let pG = clamp(p3pl(theta - EMISSION_SPREAD, a, b, c), EMISSION_EPS, 1 - EMISSION_EPS);
    const pS = clamp(1 - p3pl(theta + EMISSION_SPREAD, a, b, c), EMISSION_EPS, 1 - EMISSION_EPS);
    // Fast-guess check, skipped where the inflated guess would make the model degenerate.
    const rtUsable = P_G_INFLATED + pS < 1 - EMISSION_EPS;
    const flagged = rtUsable && ans.correct && ans.rtMs > 0 && ans.rtMs < RT_GUESS_MS && p3pl(theta, a, b, 0) < IRT_SURPRISE;
    if (flagged) pG = Math.min(P_G_INFLATED, P_G_CLAMP_MAX);

    const pL = cur.p;
    const likeKnown = ans.correct ? 1 - pS : pS;
    const likeUnknown = ans.correct ? pG : 1 - pG;
    const cond = (pL * likeKnown) / (pL * likeKnown + (1 - pL) * likeUnknown);
    const pAfter = clamp(cond + (1 - cond) * NO_LEARNING, P_L_MIN, P_L_MAX);

    state[ans.concept] = { p: pAfter, attempts: cur.attempts + 1, correct: cur.correct + (ans.correct ? 1 : 0) };
    steps.push({
      math: {
        pBefore: pL, pG, pS, flaggedGuess: flagged, likeKnown, likeUnknown, pAfter,
        seeded: first && st.seeded, seedValue: first ? st.seedValue : undefined,
        learnedFrom: first ? st.learnedFrom : undefined, pT: first ? st.pT : undefined,
      },
      mastery: Object.fromEntries(Object.entries(state).map(([k, v]) => [k, { ...v }])),
    });
  }
  return steps;
}

/** EAP θ after an attempt, prior centred on the current θ (evaluator.py). */
export function eapTheta(theta: number, se: number, answers: Answer[]) {
  const sd = Math.sqrt(Math.max(1e-3, Math.min(se, 1)) ** 2 + DRIFT_SD ** 2);
  const n = 121;
  let sw = 0, s1 = 0, s2 = 0;
  const logw: number[] = [];
  const grid: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = -4 + (8 * i) / (n - 1);
    let lw = -0.5 * ((t - theta) / sd) ** 2;
    for (const a of answers) {
      const p = clamp(p3pl(t, a.item.a, a.item.b, a.item.c), 1e-9, 1 - 1e-9);
      lw += Math.log(a.correct ? p : 1 - p);
    }
    grid.push(t); logw.push(lw);
  }
  const mx = Math.max(...logw);
  logw.forEach((lw, i) => { const w = Math.exp(lw - mx); sw += w; s1 += w * grid[i]; s2 += w * grid[i] ** 2; });
  const mean = s1 / sw;
  return { theta: mean, se: Math.sqrt(Math.max(0, s2 / sw - mean ** 2)) };
}

// ── Prerequisite trace (port of backend/src/services/learningPath.ts) ─────────
export interface Upstream { code: string; depth: number; level: number; mastery: number | null; isGap: boolean }
export interface PathStep { code: string; role: 'prerequisite' | 'target'; mastery: number | null; reason: string }
export interface Trace {
  target: string;
  upstream: Upstream[];
  weakest: (Upstream & { reason: 'lowest_mastery' | 'not_assessed' }) | null;
  path: PathStep[];
  ready: boolean;
  /** edges walked from the target back to every upstream concept */
  walked: Edge[];
}

export function prereqIndex(edges: Edge[]) {
  const idx = new Map<string, string[]>();
  for (const e of edges) {
    if (e.from === e.to) continue;
    const l = idx.get(e.to) || [];
    if (!l.includes(e.from)) l.push(e.from);
    idx.set(e.to, l);
  }
  return idx;
}

export function traceLearningPath(target: string, edges: Edge[], mastery: Mastery): Trace {
  const pre = prereqIndex(edges);
  const dist = new Map<string, { depth: number; level: number }>();
  let frontier = [target];
  const seen = new Set([target]);
  for (let d = 1; frontier.length; d++) {
    const next: string[] = [];
    for (const t of frontier) for (const p of pre.get(t) || []) {
      if (seen.has(p)) continue;
      seen.add(p); dist.set(p, { depth: d, level: d }); next.push(p);
    }
    frontier = next;
  }
  const onPath = new Set([target]);
  const walk = (t: string, d: number) => {
    for (const p of pre.get(t) || []) {
      if (onPath.has(p) || !dist.has(p)) continue;
      const cur = dist.get(p)!;
      if (d + 1 > cur.level) cur.level = d + 1;
      onPath.add(p); walk(p, d + 1); onPath.delete(p);
    }
  };
  walk(target, 0);

  const upstream: Upstream[] = [...dist.entries()].map(([code, { depth, level }]) => {
    const m = mastery[code];
    return { code, depth, level, mastery: m ? m.p : null, isGap: !m || m.p < PREREQ_GAP_THRESHOLD };
  });
  upstream.sort((a, b) => a.depth - b.depth || a.code.localeCompare(b.code));

  const gaps = upstream.filter(u => u.isGap);
  const assessed = gaps.filter(u => u.mastery !== null);
  let weakest: Trace['weakest'] = null;
  if (assessed.length) weakest = { ...[...assessed].sort((a, b) => a.mastery! - b.mastery! || b.level - a.level)[0], reason: 'lowest_mastery' };
  else if (gaps.length) weakest = { ...[...gaps].sort((a, b) => b.level - a.level || a.depth - b.depth)[0], reason: 'not_assessed' };

  const gapSteps: PathStep[] = gaps
    .sort((a, b) => b.level - a.level || (a.mastery ?? 2) - (b.mastery ?? 2))
    .map(u => ({
      code: u.code, role: 'prerequisite', mastery: u.mastery,
      reason: u.mastery === null ? 'not assessed yet'
        : `mastery ${Math.round(u.mastery * 100)}% is below ${Math.round(PREREQ_GAP_THRESHOLD * 100)}%`,
    }));
  const t = mastery[target];
  const path: PathStep[] = [...gapSteps, {
    code: target, role: 'target', mastery: t ? t.p : null,
    reason: gapSteps.length ? 'after its prerequisites' : 'prerequisites are in place',
  }];

  const inTrace = new Set([target, ...dist.keys()]);
  const walked = edges.filter(e => inTrace.has(e.from) && inTrace.has(e.to));
  return { target, upstream, weakest, path, ready: gapSteps.length === 0, walked };
}

// ── Tutor profile (rag/tutor.py build_profile + tutor_store first approach) ───
const FIRST_APPROACH = { foundational: 'analogy', intermediate: 'worked_example', advanced: 'principle_first' } as const;
export function tutorProfile(theta: number, thetaSe: number, mastery: number, weakPrereqs: string[]) {
  const band = mastery < RAG_WEAK ? 'weak' : mastery >= RAG_SECURE ? 'secure' : 'developing';
  const ability = thetaSe <= 0.9
    ? (theta < -0.8 ? 'foundational' : theta > 0.8 ? 'advanced' : 'intermediate')
    : ({ weak: 'foundational', developing: 'intermediate', secure: 'intermediate' } as const)[band];
  return { band, ability, approach: FIRST_APPROACH[ability], weakPrereqs };
}

// ── Graph layout: prerequisite depth left → right ─────────────────────────────
export function layoutGraph(concepts: Concept[], edges: Edge[], width: number, height: number, pad = 48) {
  const codes = new Set(concepts.map(c => c.code));
  const es = edges.filter(e => codes.has(e.from) && codes.has(e.to));
  const pre = prereqIndex(es);
  const level = new Map<string, number>();
  const lv = (c: string): number => {
    if (level.has(c)) return level.get(c)!;
    level.set(c, 0);
    const v = Math.max(0, ...(pre.get(c) || []).map(p => lv(p) + 1));
    level.set(c, v);
    return v;
  };
  concepts.forEach(c => lv(c.code));
  const nLevels = Math.max(...level.values()) + 1;
  const cols: string[][] = Array.from({ length: nLevels }, () => []);
  // initial order: by topic then code, so topics stay together
  [...concepts].sort((a, b) => a.topic.localeCompare(b.topic) || a.code.localeCompare(b.code))
    .forEach(c => cols[level.get(c.code)!].push(c.code));

  // barycentre sweeps to reduce crossings
  const pos = new Map<string, number>();
  const setPos = () => cols.forEach(col => col.forEach((c, i) => pos.set(c, (i + 0.5) / col.length)));
  setPos();
  const nbrs = new Map<string, string[]>();
  es.forEach(e => { nbrs.set(e.to, [...(nbrs.get(e.to) || []), e.from]); nbrs.set(e.from, [...(nbrs.get(e.from) || []), e.to]); });
  for (let it = 0; it < 12; it++) {
    const order = it % 2 === 0 ? cols.keys() : [...cols.keys()].reverse();
    for (const li of order) {
      const bary = (c: string) => {
        const ns = (nbrs.get(c) || []).filter(n => Math.abs(level.get(n)! - li) >= 1);
        return ns.length ? ns.reduce((s, n) => s + pos.get(n)!, 0) / ns.length : pos.get(c)!;
      };
      cols[li].sort((a, b) => bary(a) - bary(b));
      setPos();
    }
  }

  const xy: Record<string, { x: number; y: number; level: number }> = {};
  const colW = (width - pad * 2) / Math.max(1, nLevels - 1);
  cols.forEach((col, li) => {
    const gap = (height - pad * 2) / Math.max(col.length, 1);
    col.forEach((c, i) => {
      xy[c] = { x: pad + li * colW, y: pad + gap * (i + 0.5), level: li };
    });
  });
  return { xy, edges: es, nLevels };
}
