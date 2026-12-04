/**
 * Knowledge-graph replay: turns a student's real BKT history into frames.
 *
 * Nothing here is scripted. Frame 0 is "before any quiz"; frame k is the state
 * of every topic after the student's k-th submitted attempt, read from
 * TopicMasteryEvent (GET /mastery/history/...). The gap rules mirror the
 * backend's learning path (learningPath.ts): a prerequisite is a gap when it was
 * never assessed or its mastery is below PREREQ_GAP_THRESHOLD.
 */

export const MASTERED = 0.95; // BKT_MASTERED (backend topicMasteryService)
export const PROGRESSING = 0.5; // BKT_PROGRESSING
export const PREREQ_GAP_THRESHOLD = 0.6; // learningPath.ts / rag config

export interface GNode { id: string; label: string; chapter: string }
export interface GEdge { source: string; target: string } // prerequisite -> topic that needs it

export interface HistoryPoint {
  at: string;
  pKnown: number;
  kind: 'start' | 'attempt';
  attemptId?: string;
  itemsAnswered?: number;
  correctAnswers?: number;
}
export interface HistoryTopic { topicId: string; topicName: string; chapterName: string; points: HistoryPoint[] }

export interface AttemptInfo { quizTitle: string; topicName?: string; adaptive?: boolean }

export interface TopicDelta {
  topicId: string;
  topicName: string;
  before: number;
  after: number;
  items: number;
  correct: number;
}

export interface Frame {
  index: number;
  attemptId: string | null;
  at: string | null;
  quizTitle: string | null;
  deltas: TopicDelta[];
  mastery: Record<string, number>; // topicId -> P(known) after this frame; absent = never assessed
}

export type Status = 'none' | 'weak' | 'progressing' | 'mastered';

export function statusOf(p: number | undefined): Status {
  if (p === undefined) return 'none';
  if (p >= MASTERED) return 'mastered';
  if (p >= PROGRESSING) return 'progressing';
  return 'weak';
}

export function buildFrames(history: HistoryTopic[], attempts: Record<string, AttemptInfo>): Frame[] {
  const byAttempt = new Map<string, { at: string; deltas: TopicDelta[] }>();
  for (const t of history) {
    let prev: number | null = null;
    for (const p of t.points) {
      if (p.kind === 'start') { prev = p.pKnown; continue; }
      if (!p.attemptId) continue;
      const entry = byAttempt.get(p.attemptId) || { at: p.at, deltas: [] };
      entry.deltas.push({
        topicId: t.topicId,
        topicName: t.topicName,
        before: prev ?? p.pKnown,
        after: p.pKnown,
        items: p.itemsAnswered ?? 0,
        correct: p.correctAnswers ?? 0,
      });
      if (p.at < entry.at) entry.at = p.at;
      byAttempt.set(p.attemptId, entry);
      prev = p.pKnown;
    }
  }

  const ordered = [...byAttempt.entries()].sort((a, b) => a[1].at.localeCompare(b[1].at));
  const frames: Frame[] = [{ index: 0, attemptId: null, at: null, quizTitle: null, deltas: [], mastery: {} }];
  let mastery: Record<string, number> = {};
  for (const [attemptId, e] of ordered) {
    mastery = { ...mastery };
    for (const d of e.deltas) mastery[d.topicId] = d.after;
    frames.push({
      index: frames.length,
      attemptId,
      at: e.at,
      quizTitle: attempts[attemptId]?.quizTitle ?? null,
      deltas: e.deltas,
      mastery,
    });
  }
  return frames;
}

// ── Gap analysis for one frame ────────────────────────────────────────────────

export interface FrameAnalysis {
  /** Topic this step is about: the topic the latest attempt updated. */
  focusId: string | null;
  /** Topics attempted but not mastered that still have a gap upstream. */
  blocked: Set<string>;
  /** edge key "source->target" -> kind of problem on that edge */
  edgeState: Map<string, 'gap' | 'unassessed' | 'ok'>;
  /** Weakest upstream gap of the focus topic (what to study first), if any. */
  studyFirst: { topicId: string; mastery: number | null } | null;
  /** All upstream gaps of the focus topic, nearest first. */
  focusGaps: { topicId: string; mastery: number | null }[];
  focusReady: boolean;
  /** blocked topic -> its assessed-weak or unassessed upstream prerequisites */
  blockers: Map<string, string[]>;
}

export const edgeKey = (e: GEdge) => `${e.source}->${e.target}`;

function prereqIndex(edges: GEdge[]) {
  const idx = new Map<string, string[]>();
  for (const e of edges) {
    if (e.source === e.target) continue;
    const list = idx.get(e.target) || [];
    if (!list.includes(e.source)) list.push(e.source);
    idx.set(e.target, list);
  }
  return idx;
}

/** Every topic upstream of `target`, with the most hops from it (for ordering). */
function upstreamOf(target: string, idx: Map<string, string[]>) {
  const level = new Map<string, number>();
  const visit = (id: string, d: number, seen: Set<string>) => {
    for (const p of idx.get(id) || []) {
      if (seen.has(p)) continue;
      if ((level.get(p) ?? -1) < d) level.set(p, d);
      seen.add(p);
      visit(p, d + 1, seen);
      seen.delete(p);
    }
  };
  visit(target, 1, new Set([target]));
  return level;
}

const isGap = (p: number | undefined) => p === undefined || p < PREREQ_GAP_THRESHOLD;

export function analyseFrame(frame: Frame, edges: GEdge[]): FrameAnalysis {
  const idx = prereqIndex(edges);
  const m = frame.mastery;

  const edgeState = new Map<string, 'gap' | 'unassessed' | 'ok'>();
  const blocked = new Set<string>();

  // Every attempted topic shows the state of its prerequisite chain; only
  // topics still being worked on (not mastered) count as blocked.
  for (const t of Object.keys(m)) {
    const up = upstreamOf(t, idx);
    const chain = new Set([t, ...up.keys()]);
    let hasGap = false;
    for (const e of edges) {
      if (!chain.has(e.target) || !up.has(e.source)) continue;
      const p = m[e.source];
      const kind = p === undefined ? 'unassessed' : p < PREREQ_GAP_THRESHOLD ? 'gap' : 'ok';
      if (kind !== 'ok') hasGap = true;
      const prev = edgeState.get(edgeKey(e));
      // gap beats unassessed beats ok
      if (!prev || kind === 'gap' || (kind === 'unassessed' && prev === 'ok')) edgeState.set(edgeKey(e), kind);
    }
    if (hasGap && m[t] < MASTERED) blocked.add(t);
  }

  const focusId = frame.deltas.length
    ? [...frame.deltas].sort((a, b) => a.after - b.after)[0].topicId
    : null;

  let studyFirst: FrameAnalysis['studyFirst'] = null;
  let focusGaps: FrameAnalysis['focusGaps'] = [];
  let focusReady = true;
  if (focusId) {
    const up = upstreamOf(focusId, idx);
    const gaps = [...up.entries()]
      .filter(([id]) => isGap(m[id]))
      .map(([id, level]) => ({ topicId: id, mastery: m[id] ?? null, level }));
    focusReady = gaps.length === 0;
    focusGaps = [...gaps].sort((a, b) => a.level - b.level).map(({ topicId, mastery }) => ({ topicId, mastery }));
    // Same choice as the backend: lowest assessed mastery first, otherwise the deepest unassessed root.
    const assessed = gaps.filter(g => g.mastery !== null).sort((a, b) => a.mastery! - b.mastery!);
    const unassessed = gaps.filter(g => g.mastery === null).sort((a, b) => b.level - a.level);
    const pick = assessed[0] ?? unassessed[0];
    if (pick) studyFirst = { topicId: pick.topicId, mastery: pick.mastery };
  }
  if (!studyFirst) {
    // The focus topic is fine, but something else is still blocked: point at its weakest gap.
    const gaps = [...blocked].flatMap(t => [...upstreamOf(t, idx).keys()])
      .filter(id => m[id] !== undefined && m[id] < PREREQ_GAP_THRESHOLD)
      .sort((a, b) => m[a] - m[b]);
    if (gaps[0]) studyFirst = { topicId: gaps[0], mastery: m[gaps[0]] };
  }

  const blockers = new Map<string, string[]>();
  blocked.forEach(t => blockers.set(t, [...upstreamOf(t, idx).keys()].filter(id => isGap(m[id]))));

  return { focusId, blocked, edgeState, studyFirst, focusGaps, focusReady, blockers };
}

// ── Layout: one band per chapter, columns by prerequisite depth ─────────────

export interface Layout {
  pos: Record<string, { x: number; y: number }>;
  bands: { chapter: string; y: number; h: number }[];
  width: number;
  height: number;
  nodes: GNode[];
}

export function layoutGraph(all: GNode[], edges: GEdge[], alwaysShow: Set<string>): Layout {
  const connected = new Set<string>();
  edges.forEach(e => { connected.add(e.source); connected.add(e.target); });
  const nodes = all.filter(n => connected.has(n.id) || alwaysShow.has(n.id));
  const ids = new Set(nodes.map(n => n.id));
  const idx = prereqIndex(edges.filter(e => ids.has(e.source) && ids.has(e.target)));

  const depth = new Map<string, number>();
  const depthOf = (id: string, stack = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (stack.has(id)) return 0;
    stack.add(id);
    const ps = idx.get(id) || [];
    const d = ps.length ? Math.max(...ps.map(p => depthOf(p, stack) + 1)) : 0;
    stack.delete(id);
    depth.set(id, d);
    return d;
  };
  nodes.forEach(n => depthOf(n.id));

  const COL_W = 190, ROW_H = 104, PAD_L = 150, PAD_T = 24, BAND_GAP = 14;
  const chapters: string[] = [];
  nodes.forEach(n => { if (!chapters.includes(n.chapter)) chapters.push(n.chapter); });
  // Chapters that feed others first, so cross-chapter arrows point down the page.
  const chapterDepth = (c: string) => Math.min(...nodes.filter(n => n.chapter === c).map(n => depth.get(n.id) ?? 0));
  chapters.sort((a, b) => chapterDepth(a) - chapterDepth(b) || chapters.indexOf(a) - chapters.indexOf(b));

  const pos: Layout['pos'] = {};
  const bands: Layout['bands'] = [];
  let y = PAD_T;
  let maxDepth = 0;
  for (const c of chapters) {
    const byDepth = new Map<number, GNode[]>();
    nodes.filter(n => n.chapter === c).forEach(n => {
      const d = depth.get(n.id) ?? 0;
      maxDepth = Math.max(maxDepth, d);
      byDepth.set(d, [...(byDepth.get(d) || []), n]);
    });
    const rows = Math.max(...[...byDepth.values()].map(l => l.length));
    const h = rows * ROW_H;
    byDepth.forEach((list, d) => {
      const offset = (rows - list.length) * ROW_H / 2;
      list.forEach((n, i) => { pos[n.id] = { x: PAD_L + d * COL_W + COL_W / 2, y: y + offset + i * ROW_H + ROW_H / 2 - 8 }; });
    });
    bands.push({ chapter: c, y, h });
    y += h + BAND_GAP;
  }
  return { pos, bands, nodes, width: PAD_L + (maxDepth + 1) * COL_W + 20, height: y + 6 };
}

export function wrapLabel(s: string, max = 20): string[] {
  const words = s.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) return [lines[0], lines.slice(1).join(' ').slice(0, max - 1) + '…'];
  return lines;
}

export const pct = (p: number | null | undefined) => (p === null || p === undefined ? '—' : `${Math.round(p * 100)}%`);
