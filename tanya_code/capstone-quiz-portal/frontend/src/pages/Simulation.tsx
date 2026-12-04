/**
 * Knowledge Graph Simulation — a presentation page that replays how Synapse
 * updates concept mastery (BKT), re-estimates ability (IRT θ) and walks the
 * prerequisite graph to diagnose a wrong answer.
 *
 * Public route: /simulation (no login, no backend needed — the maths runs in
 * src/sim/engine.ts, a checked port of the production Python/Node code).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import rawData from '../data/simGraph.json';
import {
  type Concept, type GraphData, type Trace,
  MASTERY_THRESHOLD, PREREQ_GAP_THRESHOLD, PROGRESSING_CUTOFF, layoutGraph,
} from '../sim/engine';
import { KEY_QUESTION, buildScenario, type StudentScript } from '../sim/scenario';
import { buildTimeline, type Frame, type StudentFrame } from '../sim/timeline';
import './simulation.css';

const data = rawData as GraphData;
type SID = 'A' | 'B';
type View = 'compare' | SID;

// ── colour ───────────────────────────────────────────────────────────────────
const STOPS: [number, string][] = [
  [0, '#E5484D'], [0.45, '#F0883A'], [0.6, '#F5C04A'], [0.8, '#8BCB5A'], [0.95, '#22C55E'], [1, '#16A34A'],
];
const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function masteryColor(p: number | null): string {
  if (p === null) return '#2A2E39';
  for (let i = 1; i < STOPS.length; i++) {
    const [p1, c1] = STOPS[i];
    if (p <= p1) {
      const [p0, c0] = STOPS[i - 1];
      const t = (p - p0) / (p1 - p0);
      const a = hex(c0), b = hex(c1);
      return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`;
    }
  }
  return STOPS[STOPS.length - 1][1];
}
const pct = (p: number | null | undefined) => (p === null || p === undefined ? '—' : `${Math.round(p * 100)}%`);
const signed = (x: number) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2);
const fmtTheta = (x: number) => (x < 0 ? '−' : '') + Math.abs(x).toFixed(2);

function useTween(target: number, ms = 650) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      const cur = a + (target - a) * e;
      from.current = cur;
      setV(cur);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const conceptByCode = new Map(data.concepts.map(c => [c.code, c]));
const cname = (code: string) => conceptByCode.get(code)?.name ?? code;

// ── Graph ────────────────────────────────────────────────────────────────────
interface GraphProps {
  concepts: Concept[];
  sf: StudentFrame;
  compact: boolean;
  width: number;
  height: number;
}

const GraphView: React.FC<GraphProps> = ({ concepts, sf, compact, width, height }) => {
  const { xy, edges, nLevels } = useMemo(() => layoutGraph(concepts, data.edges, width, height, compact ? 34 : 44), [concepts, width, height, compact]);
  const r = compact ? 12 : 15;
  const active = sf.answer?.concept;
  const trace: Trace | undefined = sf.trace;
  const gapSet = new Set(trace?.upstream.filter(u => u.isGap).map(u => u.code) ?? []);
  const okSet = new Set(trace?.upstream.filter(u => !u.isGap).map(u => u.code) ?? []);
  const walked = new Set(trace?.walked.map(e => `${e.from}>${e.to}`) ?? []);
  const pathOrder = new Map(trace?.path.map((p, i) => [p.code, i + 1]) ?? []);
  const root = trace?.weakest?.code;
  const isFocus = (code: string) => code === active || gapSet.has(code) || okSet.has(code);
  const colW = (width - (compact ? 68 : 88)) / Math.max(1, nLevels - 1);

  return (
    <svg className="kgs-graph" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
      <defs>
        <marker id="kgs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#4A5060" />
        </marker>
        <filter id="kgs-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* prerequisite-depth columns */}
      {Array.from({ length: nLevels }, (_, i) => {
        const x = (compact ? 34 : 44) + i * colW;
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={14} y2={height - 6} className="kgs-col" />
            <text x={x} y={12} className="kgs-col-label" textAnchor="middle">{`L${i}`}</text>
          </g>
        );
      })}

      {/* edges */}
      {edges.map(e => {
        const a = xy[e.from], b = xy[e.to];
        if (!a || !b) return null;
        const key = `${e.from}>${e.to}`;
        const isWalked = walked.has(key);
        const cls = isWalked ? (gapSet.has(e.from) ? 'kgs-edge walk-gap' : 'kgs-edge walk-ok') : 'kgs-edge';
        const x1 = a.x + r + 2, x2 = b.x - r - 4;
        const mx = (x1 + x2) / 2;
        return <path key={key} className={cls} d={`M${x1},${a.y} C${mx},${a.y} ${mx},${b.y} ${x2},${b.y}`} markerEnd="url(#kgs-arrow)" />;
      })}

      {/* nodes */}
      {concepts.map(c => {
        const p = xy[c.code];
        if (!p) return null;
        const m = sf.mastery[c.code];
        const val = m ? m.p : null;
        const fill = masteryColor(val);
        const isActive = c.code === active;
        const circ = 2 * Math.PI * (r + 4);
        const short = c.name.length > 16 ? c.name.slice(0, 15) + '…' : c.name;
        return (
          <g key={c.code} transform={`translate(${p.x},${p.y})`} className={`kgs-node ${val === null ? 'unassessed' : ''} ${isActive ? 'active' : ''}`}>
            <title>{`${c.code} · ${c.name}\n${c.topic}\nMastery: ${pct(val)}`}</title>
            {isActive && <circle r={r + 6} className={`kgs-pulse ${sf.answer?.correct ? 'ok' : 'bad'}`} />}
            {c.code === root && <circle r={r + 9} className="kgs-root-halo" />}
            {gapSet.has(c.code) && c.code !== root && <circle r={r + 7} className="kgs-gap-ring" />}
            {okSet.has(c.code) && <circle r={r + 7} className="kgs-ok-ring" />}
            <circle r={r + 4} className="kgs-arc-bg" />
            {val !== null && (
              <circle r={r + 4} className="kgs-arc" stroke={fill}
                strokeDasharray={`${circ * val} ${circ}`} transform="rotate(-90)" />
            )}
            <circle r={r} fill={fill} className="kgs-dot" filter={val !== null && val >= MASTERY_THRESHOLD ? 'url(#kgs-glow)' : undefined} />
            <text className="kgs-code" textAnchor="middle" dy="0.35em" fontSize={compact ? 8 : 9.5}>{c.code}</text>
            {!compact && !isFocus(c.code) && (
              <text className="kgs-label faint" textAnchor="middle" y={r + 15} fontSize={9.5}>{short}</text>
            )}
          </g>
        );
      })}

      {/* focus layer: labels, path order, root-cause tag — drawn above every node */}
      {concepts.filter(c => isFocus(c.code) && xy[c.code]).map(c => {
        const p = xy[c.code];
        const m = sf.mastery[c.code];
        const val = m ? m.p : null;
        const order = pathOrder.get(c.code);
        const left = p.x > width * 0.82;
        const name = c.name.length > 24 ? c.name.slice(0, 23) + '…' : c.name;
        return (
          <g key={`f-${c.code}`} transform={`translate(${p.x},${p.y})`} className="kgs-focus">
            <text className={`kgs-label ${c.code === active ? 'hi' : ''}`} x={left ? -(r + 9) : r + 9} dy="0.35em"
              textAnchor={left ? 'end' : 'start'} fontSize={compact ? 10.5 : 12}>
              {name}
              {val !== null && <tspan className="kgs-label-val"> {pct(val)}</tspan>}
            </text>
            {order !== undefined && (
              <g transform={`translate(${-r - 6},${-r - 6})`}>
                <circle r={8} className="kgs-order" />
                <text textAnchor="middle" dy="0.35em" className="kgs-order-t">{order}</text>
              </g>
            )}
            {c.code === root && (
              <g transform={`translate(0,${r + 20})`}>
                <rect x={-34} y={-8} width={68} height={16} rx={8} className="kgs-root-tag" />
                <text textAnchor="middle" dy="0.35em" className="kgs-root-tag-t">ROOT CAUSE</text>
              </g>
            )}
          </g>
        );
      })}

      <text x={width / 2} y={height - 8} textAnchor="middle" className="kgs-axis">foundations  ─────────  prerequisite depth  ─────────▶  builds on them</text>
    </svg>
  );
};

// ── Student header ───────────────────────────────────────────────────────────
const StudentHeader: React.FC<{ script: StudentScript; sf: StudentFrame }> = ({ script, sf }) => {
  const th = useTween(sf.theta);
  const se = useTween(sf.se);
  const vals = Object.values(sf.mastery).map(m => m.p);
  const counts = {
    m: vals.filter(v => v >= MASTERY_THRESHOLD).length,
    p: vals.filter(v => v >= PROGRESSING_CUTOFF && v < MASTERY_THRESHOLD).length,
    n: vals.filter(v => v < PROGRESSING_CUTOFF).length,
  };
  return (
    <div className="kgs-student-head">
      <div className={`kgs-avatar s${script.id}`}>{script.id}</div>
      <div className="kgs-student-meta">
        <div className="kgs-student-name">{script.name}</div>
        <div className="kgs-student-tag">{script.tagline}</div>
      </div>
      <div className="kgs-theta" title="IRT ability estimate (EAP) ± standard error">
        <span className="kgs-theta-sym">θ</span>
        <span className="kgs-theta-val">{fmtTheta(th)}</span>
        <span className="kgs-theta-se">± {se.toFixed(2)}</span>
      </div>
      <div className="kgs-counts">
        <span className="c-n" title="Needs revision (< 50%)"><b>{counts.n}</b> revise</span>
        <span className="c-p" title="Progressing (50–95%)"><b>{counts.p}</b> progressing</span>
        <span className="c-m" title="Mastered (≥ 95%)"><b>{counts.m}</b> mastered</span>
      </div>
    </div>
  );
};

// ── Detail card ──────────────────────────────────────────────────────────────
interface CardProps {
  frame: Frame;
  sid: SID;
  sf: StudentFrame;
  showMath: boolean;
  flipped: boolean;
  onFlip?: () => void;
  stacked?: boolean;
}

const MasteryBar: React.FC<{ from: number; to: number }> = ({ from, to }) => {
  const v = useTween(to);
  return (
    <div className="kgs-mbar">
      <div className="kgs-mbar-track">
        <div className="kgs-mbar-from" style={{ left: `${from * 100}%` }} />
        <div className="kgs-mbar-fill" style={{ width: `${v * 100}%`, background: masteryColor(v) }} />
        <div className="kgs-mbar-tick" style={{ left: `${PREREQ_GAP_THRESHOLD * 100}%` }} title="60% — prerequisite gap line" />
        <div className="kgs-mbar-tick m" style={{ left: `${MASTERY_THRESHOLD * 100}%` }} title="95% — mastered" />
      </div>
      <div className="kgs-mbar-nums"><span>{pct(from)}</span><span className="arrow">→</span><strong style={{ color: masteryColor(to) }}>{pct(v)}</strong></div>
    </div>
  );
};

const DetailCard: React.FC<CardProps> = ({ frame, sf, showMath, flipped, onFlip, stacked }) => {
  if (frame.kind === 'intro') {
    return (
      <div className="kgs-card intro">
        <p><strong>θ = {fmtTheta(sf.theta)}</strong> from the diagnostic test (IRT). No concept has been assessed yet, so every node is grey.</p>
        <p className="muted">When a concept is first tested, its starting mastery P(L₀) is predicted from θ and the item difficulties. That's the IRT → BKT cold start.</p>
      </div>
    );
  }
  if (frame.kind === 'end') {
    const d = sf.theta - (sf.thetaBefore ?? sf.theta);
    return (
      <div className="kgs-card end">
        <div className="kgs-card-title">{frame.attemptLabel} submitted · ability re-estimated</div>
        <div className="kgs-theta-change">
          θ {fmtTheta(sf.thetaBefore ?? sf.theta)} <span className="arrow">→</span> <strong>{fmtTheta(sf.theta)}</strong>
          <span className={`delta ${d >= 0 ? 'up' : 'down'}`}>{signed(d)}</span>
          <span className="muted"> SE {sf.se.toFixed(2)}</span>
        </div>
        <p className="muted">EAP over all answers, prior centred on the previous θ. Before the next quiz, BKT adds learning P(T) to each concept the next time it is tested.</p>
      </div>
    );
  }
  const ans = sf.answer!, m = sf.math!;
  const c = conceptByCode.get(ans.concept)!;
  const trace = sf.trace;
  return (
    <div className={`kgs-card ${stacked ? 'stacked' : ''}`}>
      <div className="kgs-card-col">
        <div className="kgs-q-head">
          <span className="kgs-q-n">Q{frame.q + 1}</span>
          <span className="kgs-q-concept">{c.name}</span>
          <span className="kgs-chip mono">{c.code}</span>
          <span className="kgs-chip mono" title="IRT difficulty b / discrimination a">b {ans.item.b.toFixed(2)} · a {ans.item.a.toFixed(2)}</span>
        </div>
        <div className="kgs-q-text">{ans.item.text}</div>
        <div className="kgs-answer-row">
          <span className={`kgs-verdict ${ans.correct ? 'ok' : 'bad'}`}>{ans.correct ? '✓ Correct' : '✗ Wrong'}</span>
          <span className="muted">{Math.round(ans.rtMs / 1000)} s</span>
          {flipped && <span className="kgs-chip warn">what-if</span>}
          {onFlip && <button className="kgs-flip" onClick={onFlip} title="Flip this answer and recompute everything">⇄ flip answer</button>}
        </div>
        <div className="kgs-sub">Mastery of {c.code}</div>
        <MasteryBar from={m.learnedFrom ?? m.pBefore} to={m.pAfter} />
        <div className="kgs-note">
          {m.seeded && <>First time assessed: P(L₀) = <b>{pct(m.seedValue)}</b> predicted from θ (IRT cold start). </>}
          {m.learnedFrom !== undefined && <>Learning since last quiz: {pct(m.learnedFrom)} + P(T)={m.pT!.toFixed(2)} → <b>{pct(m.pBefore)}</b>. </>}
          {m.flaggedGuess && <>⚡ Too fast and unlikely at this θ: treated as a probable guess. </>}
        </div>
        {showMath && (
          <div className="kgs-math">
            <div>guess P(G) = P₃PL(θ−1) = <b>{m.pG.toFixed(3)}</b></div>
            <div>slip&nbsp; P(S) = 1 − P₃PL(θ+1) = <b>{m.pS.toFixed(3)}</b></div>
            <div>
              P(L|{ans.correct ? '✓' : '✗'}) = {m.pBefore.toFixed(2)}·{m.likeKnown.toFixed(2)} / ({m.pBefore.toFixed(2)}·{m.likeKnown.toFixed(2)} + {(1 - m.pBefore).toFixed(2)}·{m.likeUnknown.toFixed(2)}) = <b>{m.pAfter.toFixed(3)}</b>
            </div>
          </div>
        )}
      </div>
      <div className="kgs-card-col">
        {!trace && (
          <div className="kgs-diag calm">
            <div className="kgs-sub">Diagnosis</div>
            <p>Correct answer: mastery goes up. No trace needed.</p>
          </div>
        )}
        {trace && (
          <div className={`kgs-diag ${trace.ready ? 'ready' : 'gap'}`}>
            <div className="kgs-sub">Prerequisite trace ({trace.upstream.length} upstream concept{trace.upstream.length === 1 ? '' : 's'} checked)</div>
            {trace.weakest ? (
              <p>Root cause: <b>{cname(trace.weakest.code)}</b> <span className="mono">({trace.weakest.code})</span> at {pct(trace.weakest.mastery)}, below the {Math.round(PREREQ_GAP_THRESHOLD * 100)}% gap line.</p>
            ) : trace.upstream.length ? (
              <p>All prerequisites are at or above {Math.round(PREREQ_GAP_THRESHOLD * 100)}%, so the mistake is in <b>{c.name}</b> itself.</p>
            ) : (
              <p><b>{c.name}</b> has no prerequisites. Revise it directly.</p>
            )}
            <div className="kgs-path">
              {trace.path.map((s, i) => (
                <React.Fragment key={s.code}>
                  {i > 0 && <span className="kgs-path-arrow">→</span>}
                  <span className={`kgs-path-step ${s.role}`} title={s.reason}>
                    <span className="n">{i + 1}</span>{s.code}<span className="v">{pct(s.mastery)}</span>
                  </span>
                </React.Fragment>
              ))}
            </div>
            {sf.tutor && (
              <div className="kgs-tutor">
                <span className="kgs-tutor-ico">✦</span>
                <span>
                  AI tutor: <b>{sf.tutor.approach.replace('_', ' ')}</b>, {sf.tutor.ability} language, {sf.tutor.band} mastery
                  {sf.tutor.weakPrereqs.length > 0 && <>, refresher on {sf.tutor.weakPrereqs.join(', ')}</>}. Retrieves only these concepts' NCERT passages.
                </span>
              </div>
            )}
          </div>
        )}
        {stacked && <ConceptList mastery={sf.mastery} active={ans.concept} />}
      </div>
    </div>
  );
};

const ConceptList: React.FC<{ mastery: StudentFrame['mastery']; active?: string }> = ({ mastery, active }) => {
  const rows = Object.entries(mastery);
  if (!rows.length) return null;
  return (
    <div className="kgs-clist">
      <div className="kgs-sub">Assessed concepts</div>
      {rows.map(([code, m]) => (
        <div key={code} className={`kgs-crow ${code === active ? 'on' : ''}`}>
          <span className="mono code">{code}</span>
          <span className="name">{cname(code)}</span>
          <span className="bar"><i style={{ width: `${m.p * 100}%`, background: masteryColor(m.p) }} /></span>
          <span className="mono v">{pct(m.p)}</span>
        </div>
      ))}
    </div>
  );
};

// ── Narration ────────────────────────────────────────────────────────────────
function narrate(frame: Frame, view: View, scripts: StudentScript[]): string {
  const ids: SID[] = view === 'compare' ? ['A', 'B'] : [view];
  const name = (id: SID) => scripts.find(s => s.id === id)!.name;
  if (frame.kind === 'intro') {
    return view === 'compare'
      ? 'Two students take the same Electricity quiz. Each circle is a concept; arrows run from a prerequisite to the concept that builds on it.'
      : `${name(ids[0])} starts with θ = ${fmtTheta(frame.students[ids[0]].theta)} from the diagnostic. Each circle is a concept; arrows run from a prerequisite to the concept that builds on it.`;
  }
  if (frame.kind === 'end') {
    return ids.map(id => `${name(id)}: θ ${fmtTheta(frame.students[id].thetaBefore!)} → ${fmtTheta(frame.students[id].theta)}`).join(' · ')
      + '. Ability is re-estimated from the whole quiz.';
  }
  const sfs = ids.map(id => ({ id, sf: frame.students[id] }));
  const concept = cname(sfs[0].sf.answer!.concept);
  const wrong = sfs.filter(s => !s.sf.answer!.correct);
  if (view === 'compare' && wrong.length === 2 && sfs[0].sf.answer!.concept === sfs[1].sf.answer!.concept) {
    const [a, b] = sfs.map(s => s.sf.trace!);
    const say = (t: Trace, id: SID) => t.weakest
      ? `${name(id)}'s trace finds ${cname(t.weakest.code)} at ${pct(t.weakest.mastery)}, so the root cause is upstream`
      : `${name(id)}'s prerequisites are all secure, so the fix is ${concept} itself`;
    return `Same mistake on ${concept}, different diagnosis. ${say(a, 'A')}; ${say(b, 'B')}.`;
  }
  if (wrong.length) {
    const w = wrong[0];
    const t = w.sf.trace!;
    const why = t.weakest ? `the trace points back to ${cname(t.weakest.code)} (${pct(t.weakest.mastery)})` : t.upstream.length ? 'its prerequisites are secure' : 'it has no prerequisites';
    return `${name(w.id)} gets ${cname(w.sf.answer!.concept)} wrong: mastery ${pct(w.sf.math!.pBefore)} → ${pct(w.sf.math!.pAfter)}, and ${why}.`
      + (wrong.length === 1 && sfs.length === 2 ? ` ${name(sfs.find(s => s.id !== w.id)!.id)} answers correctly.` : '');
  }
  const seeded = sfs.find(s => s.sf.math!.seeded);
  if (seeded) return `${concept} is assessed for the first time. Its starting mastery comes from θ (IRT), then the answer updates it (BKT).`;
  return `${sfs.map(s => `${name(s.id)} ${pct(s.sf.math!.pBefore)} → ${pct(s.sf.math!.pAfter)}`).join(' · ')} on ${concept}. A correct answer raises mastery; how much depends on how hard the item is at that student's θ.`;
}

// ── Page ─────────────────────────────────────────────────────────────────────
const SCOPES = {
  electricity: { label: 'Electricity', filter: (c: Concept) => c.chapter === 'Electricity' },
  all: { label: 'Electricity + Magnetism', filter: (_c: Concept) => true },
} as const;
type Scope = keyof typeof SCOPES;

export const Simulation: React.FC = () => {
  const [view, setView] = useState<View>('compare');
  const [scope, setScope] = useState<Scope>('electricity');
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showMath, setShowMath] = useState(false);
  const [flips, setFlips] = useState<Record<string, boolean>>({});

  const scripts = useMemo(() => buildScenario(data).map(s => ({
    ...s,
    attempts: s.attempts.map((att, ai) => ({
      ...att,
      answers: att.answers.map((a, qi) => (flips[`${s.id}-${ai}-${qi}`] ? { ...a, correct: !a.correct } : a)),
    })),
  })), [flips]);
  const timeline = useMemo(() => buildTimeline(data, scripts), [scripts]);
  const frame = timeline[Math.min(idx, timeline.length - 1)];
  const concepts = useMemo(() => data.concepts.filter(SCOPES[scope].filter), [scope]);
  const keyIdx = timeline.findIndex(f => f.kind === 'answer' && f.attempt === 0 && f.q === KEY_QUESTION);

  // autoplay
  useEffect(() => {
    if (!playing) return;
    if (idx >= timeline.length - 1) { setPlaying(false); return; }
    const hasTrace = Object.values(frame.students).some(s => s.trace);
    const base = frame.kind === 'intro' ? 4200 : frame.kind === 'end' ? 4200 : hasTrace ? 5600 : 3000;
    const t = setTimeout(() => setIdx(i => i + 1), base / speed);
    return () => clearTimeout(t);
  }, [playing, idx, speed, frame, timeline.length]);

  // keyboard: space = play/pause, ←/→ = step, M = maths
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); }
      if (e.key === 'ArrowRight') { setPlaying(false); setIdx(i => Math.min(timeline.length - 1, i + 1)); }
      if (e.key === 'ArrowLeft') { setPlaying(false); setIdx(i => Math.max(0, i - 1)); }
      if (e.key.toLowerCase() === 'm') setShowMath(s => !s);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [timeline.length]);

  const ids: SID[] = view === 'compare' ? ['A', 'B'] : [view];
  const flipKey = (sid: SID) => `${sid}-${frame.attempt}-${frame.q}`;
  const flip = (sid: SID) => setFlips(f => ({ ...f, [flipKey(sid)]: !f[flipKey(sid)] }));
  const nFlips = Object.values(flips).filter(Boolean).length;

  return (
    <div className="kgs-page">
      <header className="kgs-header">
        <div className="kgs-brand">
          <div className="kgs-brand-mark">S</div>
          <div>
            <h1>Knowledge Graph Simulation</h1>
            <p>How Synapse turns answers into concept mastery, ability and a learning path</p>
          </div>
        </div>
        <div className="kgs-controls">
          <div className="kgs-seg">
            {(['compare', 'A', 'B'] as View[]).map(v => (
              <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                {v === 'compare' ? 'Compare A vs B' : `Student ${v}`}
              </button>
            ))}
          </div>
          <div className="kgs-seg">
            {(Object.keys(SCOPES) as Scope[]).map(s => (
              <button key={s} className={scope === s ? 'on' : ''} onClick={() => setScope(s)}>{SCOPES[s].label}</button>
            ))}
          </div>
          <button className={`kgs-toggle ${showMath ? 'on' : ''}`} onClick={() => setShowMath(s => !s)} title="Show the Bayes update (M)">∑ maths</button>
        </div>
      </header>

      <main className={`kgs-main ${view === 'compare' ? 'compare' : 'single'}`}>
        {ids.map(sid => {
          const script = scripts.find(s => s.id === sid)!;
          const sf = frame.students[sid];
          return (
            <section key={sid} className="kgs-panel">
              <StudentHeader script={script} sf={sf} />
              <div className="kgs-graph-wrap">
                <GraphView concepts={concepts} sf={sf} compact={view === 'compare'}
                  width={view === 'compare' ? (scope === 'all' ? 860 : 760) : (scope === 'all' ? 1180 : 1000)}
                  height={view === 'compare' ? (scope === 'all' ? 560 : 460) : (scope === 'all' ? 660 : 560)} />
              </div>
              <DetailCard frame={frame} sid={sid} sf={sf} showMath={showMath || view !== 'compare'}
                flipped={!!flips[flipKey(sid)]} onFlip={frame.kind === 'answer' ? () => flip(sid) : undefined}
                stacked={view !== 'compare'} />
            </section>
          );
        })}
      </main>

      <div className="kgs-narration" key={`${idx}-${view}`}>
        <span className="kgs-narr-tag">{frame.attemptLabel}{frame.kind === 'answer' ? ` · Q${frame.q + 1}` : frame.kind === 'end' ? ' · results' : ' · start'}</span>
        {narrate(frame, view, scripts)}
      </div>

      <footer className="kgs-footer">
        <div className="kgs-transport">
          <button onClick={() => { setPlaying(false); setIdx(0); }} title="Restart">⏮</button>
          <button onClick={() => { setPlaying(false); setIdx(i => Math.max(0, i - 1)); }} title="Back (←)">◀</button>
          <button className="play" onClick={() => setPlaying(p => !p)} title="Play / pause (space)">{playing ? '❚❚' : '▶'}</button>
          <button onClick={() => { setPlaying(false); setIdx(i => Math.min(timeline.length - 1, i + 1)); }} title="Next (→)">▶︎</button>
          <select value={speed} onChange={e => setSpeed(Number(e.target.value))} title="Speed">
            <option value={0.5}>0.5×</option><option value={1}>1×</option><option value={1.5}>1.5×</option><option value={2}>2×</option>
          </select>
          <button className="jump" onClick={() => { setPlaying(false); setIdx(keyIdx); }} title="Jump to the shared mistake">★ key moment</button>
        </div>
        <div className="kgs-timeline">
          {timeline.map((f, i) => {
            const newAttempt = i > 0 && f.attempt !== timeline[i - 1].attempt;
            return (
              <React.Fragment key={i}>
                {(i === 1 || newAttempt) && <span className="kgs-tl-sep">{f.attemptLabel}</span>}
                <button className={`kgs-tl ${i === idx ? 'cur' : ''} ${i < idx ? 'past' : ''} ${i === keyIdx ? 'key' : ''}`}
                  onClick={() => { setPlaying(false); setIdx(i); }}>
                  <span className="lbl">{f.kind === 'intro' ? 'start' : f.kind === 'end' ? 'θ' : `Q${f.q + 1}`}</span>
                  {f.kind === 'answer' && (
                    <span className="dots">
                      {ids.map(sid => <i key={sid} className={f.students[sid].answer?.correct ? 'ok' : 'bad'} />)}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="kgs-legend">
          <span className="kgs-legend-title">Mastery</span>
          <div className="kgs-gradwrap">
            <span className="kgs-grad" />
            {[[0, '0'], [50, '50'], [60, '60'], [95, '95%']].map(([l, t]) => (
              <span key={t} className="lg-lbl" style={{ left: `${l}%`, transform: l === 0 ? 'none' : undefined }}>{t}</span>
            ))}
          </div>
          <span className="lg-na"><i />not assessed</span>
          {nFlips > 0 && <button className="kgs-reset" onClick={() => setFlips({})}>reset {nFlips} what-if{nFlips > 1 ? 's' : ''}</button>}
        </div>
      </footer>
      <div className="kgs-disclaimer">Scripted scenario on real calibrated items and the real concept graph. The maths is the production BKT / IRT / learning-path code, ported 1:1.</div>
    </div>
  );
};
