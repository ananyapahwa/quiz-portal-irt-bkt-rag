import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Radio, RotateCcw, SkipForward } from 'lucide-react';
import client from '../api/client';
import {
  analyseFrame, buildFrames, edgeKey, layoutGraph, pct, statusOf, wrapLabel,
  PREREQ_GAP_THRESHOLD,
} from '../replay/replayModel';
import type { AttemptInfo, Frame, FrameAnalysis, GEdge, GNode, HistoryTopic, Layout } from '../replay/replayModel';
import './graphReplay.css';

/**
 * Knowledge-graph replay, driven by the student's real attempts.
 *
 *   student mode: GET /knowledge-graph/me, /mastery/history/me, /analytics/student, /next-quiz/me
 *   teacher mode: GET /knowledge-graph, /mastery/history/student/:id, /analytics/student/:id, /next-quiz/student/:id
 *
 * Live mode re-reads the history every few seconds and animates any new attempt in.
 */

type Mode = 'student' | 'teacher';

interface NextRec { quizTitle: string; topicId: string; topicName: string; reason: string }
interface StudentData {
  id: string;
  name: string;
  frames: Frame[];
  theta: number | null;
  next: NextRec | null;
}

const STEP_MS = 2600;
const POLL_MS = 4000;

async function loadStudent(mode: Mode, id: string, name: string): Promise<StudentData> {
  const base = mode === 'student' ? 'me' : `student/${id}`;
  const [hist, analytics, next] = await Promise.all([
    client.get(`/mastery/history/${base}`),
    client.get(mode === 'student' ? '/analytics/student' : `/analytics/student/${id}`).catch(() => ({ data: {} })),
    client.get(`/next-quiz/${base}`).catch(() => ({ data: null })),
  ]);
  const list: any[] = analytics.data?.allAttempts || analytics.data?.attempts || [];
  const attempts: Record<string, AttemptInfo> = {};
  list.forEach(a => { if (a.attemptId) attempts[a.attemptId] = { quizTitle: a.quizTitle, topicName: a.topicName, adaptive: a.adaptive }; });
  const rec = next.data?.recommendations?.[0];
  return {
    id,
    name,
    frames: buildFrames(hist.data.topics as HistoryTopic[], attempts),
    theta: typeof next.data?.theta === 'number' ? next.data.theta : null,
    next: rec ? { quizTitle: rec.quizTitle, topicId: rec.topicId, topicName: rec.topicName, reason: rec.reason } : null,
  };
}

function normaliseGraph(data: any): { nodes: GNode[]; edges: GEdge[] } {
  return {
    nodes: (data.nodes || []).map((n: any) => ({ id: n.data.id, label: n.data.label, chapter: n.data.chapter })),
    edges: (data.edges || []).map((e: any) => ({ source: e.data.source, target: e.data.target })),
  };
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

// ── Animated number ─────────────────────────────────────────────────────────

const Tween: React.FC<{ value: number | undefined }> = ({ value }) => {
  const [shown, setShown] = useState<number | undefined>(value);
  const from = useRef<number | undefined>(value);
  useEffect(() => {
    if (value === undefined || from.current === undefined) { from.current = value; setShown(value); return; }
    const a = from.current, b = value, t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [value]);
  return <>{shown === undefined ? '—' : `${Math.round(shown * 100)}%`}</>;
};

// ── Graph canvas ────────────────────────────────────────────────────────────

const R = 25;
const CIRC = 2 * Math.PI * (R + 5);

const ReplayGraph: React.FC<{
  layout: Layout;
  edges: GEdge[];
  frame: Frame;
  analysis: FrameAnalysis;
  next: NextRec | null;
  isLatest: boolean;
}> = ({ layout, edges, frame, analysis, next, isLatest }) => {
  const changed = new Map(frame.deltas.map(d => [d.topicId, d]));
  const visibleEdges = edges.filter(e => layout.pos[e.source] && layout.pos[e.target]);
  const nextId = isLatest ? next?.topicId : undefined;

  return (
    <svg className="gr-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} preserveAspectRatio="xMidYMin meet">
      <defs>
        {(['idle', 'ok', 'gap', 'unassessed'] as const).map(k => (
          <marker key={k} id={`gr-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" className={`gr-arrowhead gr-arrowhead-${k}`} />
          </marker>
        ))}
        <filter id="gr-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {layout.bands.map(b => (
        <g key={b.chapter}>
          <rect x={8} y={b.y} width={layout.width - 16} height={b.h} rx={14} className="gr-band" />
          <text x={22} y={b.y + 22} className="gr-band-label">{b.chapter.toUpperCase()}</text>
        </g>
      ))}

      {visibleEdges.map(e => {
        const a = layout.pos[e.source], b = layout.pos[e.target];
        const sameRow = Math.abs(a.y - b.y) < 2;
        const x1 = a.x + R + 6, x2 = b.x - R - 9;
        const d = sameRow
          ? `M${x1},${a.y} L${x2},${b.y}`
          : `M${x1},${a.y} C${(x1 + x2) / 2 + 10},${a.y} ${(x1 + x2) / 2 - 10},${b.y} ${x2},${b.y}`;
        const state = analysis.edgeState.get(edgeKey(e)) ?? 'idle';
        return <path key={edgeKey(e)} d={d} className={`gr-edge gr-edge-${state}`} markerEnd={`url(#gr-arrow-${state})`} />;
      })}

      {layout.nodes.map(n => {
        const p = layout.pos[n.id];
        const m = frame.mastery[n.id];
        const st = statusOf(m);
        const delta = changed.get(n.id);
        const blocked = analysis.blocked.has(n.id);
        const study = analysis.studyFirst?.topicId === n.id;
        const isNext = nextId === n.id;
        const lines = wrapLabel(n.label);
        return (
          <g key={n.id} transform={`translate(${p.x},${p.y})`} className={`gr-node gr-${st}`}>
            <title>{`${n.label}\n${m === undefined ? 'Not assessed yet' : `BKT mastery ${pct(m)}`}`}</title>
            {(study || isNext) && (
              <circle r={R + 15} className={isNext ? 'gr-halo-next' : 'gr-halo-study'} filter="url(#gr-glow)" />
            )}
            {delta && <circle key={`pulse-${frame.index}`} r={R + 5} className="gr-pulse" />}
            <circle r={R + 5} className="gr-track" />
            <circle
              r={R + 5}
              className="gr-ring"
              strokeDasharray={CIRC}
              strokeDashoffset={CIRC * (1 - (m ?? 0))}
              transform="rotate(-90)"
            />
            <circle r={R} className="gr-core" />
            <text className="gr-pct" dy="0.35em"><Tween value={m} /></text>
            {blocked && <text className="gr-lock" x={R - 2} y={-R + 2}>⛔</text>}
            {lines.map((l, i) => (
              <text key={i} className="gr-label" y={R + 20 + i * 13}>{l}</text>
            ))}
            {delta && (
              <g key={`delta-${frame.index}`} className="gr-delta-wrap">
                <text className={`gr-delta ${delta.after >= delta.before ? 'up' : 'down'}`} y={study || isNext ? -R - 21 : -R - 12}>
                  {delta.after >= delta.before ? '▲' : '▼'} {Math.abs(Math.round((delta.after - delta.before) * 100))}
                </text>
              </g>
            )}
            {(study || isNext) && (
              <text className={isNext ? 'gr-tag-next' : 'gr-tag-study'} y={-R - (delta ? 36 : 22)}>
                {isNext ? 'NEXT QUIZ' : 'STUDY FIRST'}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

// ── Narration for one frame (generated from the data) ───────────────────────

function narrate(frame: Frame, a: FrameAnalysis, names: Record<string, string>, next: NextRec | null, isLatest: boolean): string[] {
  if (frame.index === 0) return ['Before the first quiz: nothing is assessed yet, so every topic is grey.'];
  const out: string[] = [];
  for (const d of frame.deltas) {
    const dir = d.after >= d.before ? 'rose' : 'fell';
    out.push(`${d.correct}/${d.items} correct on ${d.topicName}: BKT mastery ${dir} from ${pct(d.before)} to ${pct(d.after)}.`);
  }
  if (a.focusId) {
    const focus = names[a.focusId];
    if (a.focusReady) {
      out.push(`Every prerequisite of ${focus} is in place (≥ ${Math.round(PREREQ_GAP_THRESHOLD * 100)}%), so the student can keep going on it.`);
    } else if (a.studyFirst) {
      const s = a.studyFirst;
      out.push(
        s.mastery === null
          ? `${names[s.topicId]} is a prerequisite of ${focus} that hasn't been assessed yet, so the path starts there.`
          : `${names[s.topicId]} is a prerequisite of ${focus} and is only ${pct(s.mastery)}, below ${Math.round(PREREQ_GAP_THRESHOLD * 100)}%: study it first.`,
      );
    }
  }
  a.blockers.forEach((gaps, t) => {
    if (t === a.focusId) return;
    const list = gaps.map(g => `${names[g]} (${frame.mastery[g] === undefined ? 'not assessed' : pct(frame.mastery[g])})`).join(', ');
    out.push(`${names[t]} is still blocked until ${list} reaches ${Math.round(PREREQ_GAP_THRESHOLD * 100)}%.`);
  });
  if (isLatest && next) out.push(`Engine’s next quiz: “${next.quizTitle}”. ${next.reason.charAt(0).toUpperCase()}${next.reason.slice(1)}.`);
  return out;
}

// ── One student column ──────────────────────────────────────────────────────

const StudentReplay: React.FC<{
  data: StudentData;
  step: number;
  nodes: GNode[];
  edges: GEdge[];
  onPick: (i: number) => void;
}> = ({ data, step, nodes, edges, onPick }) => {
  const idx = Math.min(step, data.frames.length - 1);
  const frame = data.frames[idx];
  const isLatest = idx === data.frames.length - 1;
  const analysis = useMemo(() => analyseFrame(frame, edges), [frame, edges]);
  const names = useMemo(() => Object.fromEntries(nodes.map(n => [n.id, n.label])), [nodes]);
  const assessed = useMemo(
    () => new Set([...data.frames.flatMap(f => Object.keys(f.mastery)), ...(data.next ? [data.next.topicId] : [])]),
    [data.frames, data.next],
  );
  const layout = useMemo(() => layoutGraph(nodes, edges, assessed), [nodes, edges, assessed]);
  const lines = narrate(frame, analysis, names, data.next, isLatest);

  return (
    <div className="gr-student">
      <div className="gr-student-head">
        <div>
          <div className="gr-student-name">{data.name}</div>
          <div className="gr-student-sub">
            {data.frames.length - 1} quiz attempt{data.frames.length === 2 ? '' : 's'}
            {data.theta !== null && <> · current θ {data.theta.toFixed(2)}</>}
          </div>
        </div>
        <div className="gr-step-pill">
          {idx === 0 ? 'Start' : `Attempt ${idx} / ${data.frames.length - 1}`}
          {isLatest && idx > 0 && <span className="gr-now">NOW</span>}
        </div>
      </div>

      <div className="gr-canvas">
        <ReplayGraph layout={layout} edges={edges} frame={frame} analysis={analysis} next={data.next} isLatest={isLatest} />
      </div>

      <div className="gr-caption" key={`${data.id}-${idx}`}>
        <div className="gr-caption-title">
          {frame.index === 0 ? 'Before any quiz' : frame.quizTitle || 'Quiz attempt'}
          {frame.at && <span className="gr-caption-date">{fmtDate(frame.at)}</span>}
        </div>
        {lines.map((l, i) => <p key={i} style={{ animationDelay: `${i * 0.35}s` }}>{l}</p>)}
      </div>

      {data.frames.length > 1 && (
        <div className="gr-attempts">
          {data.frames.map(f => (
            <button key={f.index} className={`gr-attempt ${f.index === idx ? 'on' : ''}`} onClick={() => onPick(f.index)}>
              <span className="gr-attempt-n">{f.index === 0 ? '0' : f.index}</span>
              <span className="gr-attempt-t">{f.index === 0 ? 'Start' : f.quizTitle || f.deltas.map(d => d.topicName).join(', ')}</span>
              {f.deltas[0] && (
                <span className={`gr-attempt-d ${f.deltas[0].after >= f.deltas[0].before ? 'up' : 'down'}`}>
                  {pct(f.deltas[0].before)} → {pct(f.deltas[0].after)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ── Page ────────────────────────────────────────────────────────────────────

export const GraphReplay: React.FC<{ mode: Mode }> = ({ mode }) => {
  const [graph, setGraph] = useState<{ nodes: GNode[]; edges: GEdge[] } | null>(null);
  const [roster, setRoster] = useState<{ id: string; username: string }[]>([]);
  const [selected, setSelected] = useState<string[]>([]); // teacher: up to two student ids
  const [students, setStudents] = useState<StudentData[]>([]);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const stepRef = useRef(step);
  stepRef.current = step;

  const maxStep = Math.max(0, ...students.map(s => s.frames.length - 1));

  // Graph + roster
  useEffect(() => {
    client.get(mode === 'student' ? '/knowledge-graph/me' : '/knowledge-graph')
      .then(res => {
        setGraph(normaliseGraph(res.data));
        if (mode === 'teacher') {
          const list = (res.data.students || []).map((s: any) => ({ id: s.id, username: s.username }));
          setRoster(list);
          const pick = ['student_a', 'student_b'].map(u => list.find((s: any) => s.username === u)?.id).filter(Boolean);
          setSelected(pick.length ? pick : list.slice(0, 1).map((s: any) => s.id));
        } else {
          setSelected(['me']);
        }
      })
      .catch(() => setError('Could not load the knowledge graph.'));
  }, [mode]);

  const nameFor = useCallback(
    (id: string) => (id === 'me' ? 'Your learning journey' : roster.find(s => s.id === id)?.username || 'Student'),
    [roster],
  );

  const loadAll = useCallback(async () => {
    if (!selected.length) return [];
    return Promise.all(selected.map(id => loadStudent(mode, id, nameFor(id))));
  }, [selected, mode, nameFor]);

  // (Re)load when the selection changes: start at the beginning.
  useEffect(() => {
    let cancelled = false;
    loadAll()
      .then(list => { if (!cancelled) { setStudents(list); setStep(0); setPlaying(false); } })
      .catch(() => !cancelled && setError('Could not load mastery history.'));
    return () => { cancelled = true; };
  }, [loadAll]);

  // Autoplay
  useEffect(() => {
    if (!playing) return;
    if (step >= maxStep) { setPlaying(false); return; }
    const t = setTimeout(() => setStep(s => Math.min(s + 1, maxStep)), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, step, maxStep]);

  // Live mode: poll; when a new attempt lands, show the previous state, then animate the new attempt in.
  const studentsRef = useRef(students);
  studentsRef.current = students;
  useEffect(() => {
    if (!live) return;
    const timers: number[] = [];
    const poll = window.setInterval(async () => {
      let fresh: StudentData[];
      try { fresh = await loadAll(); } catch { return; }
      const prev = studentsRef.current;
      const grew = fresh.filter((f, i) => f.frames.length > (prev[i]?.frames.length ?? 0));
      if (!grew.length) {
        setStudents(prev.map((p, i) => (fresh[i] ? { ...p, next: fresh[i].next, theta: fresh[i].theta } : p)));
        return;
      }
      const prevMax = Math.max(0, ...prev.map(s => s.frames.length - 1));
      const newMax = Math.max(0, ...fresh.map(s => s.frames.length - 1));
      setPlaying(false);
      setStudents(fresh);
      if (stepRef.current >= prevMax) setStep(Math.max(0, newMax - 1));
      timers.push(window.setTimeout(() => setStep(newMax), 900));
      setToast(mode === 'student' ? 'New quiz attempt detected: updating your graph' : `New attempt from ${grew.map(g => g.name).join(' & ')}: updating the graph`);
      timers.push(window.setTimeout(() => setToast(''), 4500));
    }, POLL_MS);
    return () => { clearInterval(poll); timers.forEach(clearTimeout); };
  }, [live, loadAll, mode]);

  if (error) return <div className="page"><div className="alert alert-danger">{error}</div></div>;
  if (!graph) return <div className="loading">Loading knowledge graph…</div>;

  const compare = students.length > 1;

  return (
    <div className="page gr-page animate-fade-in">
      <div className="gr-header">
        <div>
          <h1 className="display-heading">Knowledge Graph Replay</h1>
          <p className="gr-intro">
            Replays {mode === 'student' ? 'your' : 'the student’s'} real quiz attempts on the prerequisite graph: BKT mastery on each topic,
            prerequisite gaps (<span className="gr-key gap">red arrows</span>), what to <span className="gr-key study">study first</span>,
            and the engine’s <span className="gr-key next">next quiz</span>.
          </p>
        </div>
        {mode === 'teacher' && (
          <div className="gr-pickers">
            {[0, 1].map(slot => (
              <select
                key={slot}
                className="gr-select"
                value={selected[slot] || ''}
                onChange={e => {
                  const v = e.target.value;
                  setSelected(prev => {
                    const next = [...prev];
                    if (v) next[slot] = v; else next.splice(slot, 1);
                    return next.filter(Boolean);
                  });
                }}
              >
                <option value="">{slot === 0 ? 'Choose a student' : '+ Compare with…'}</option>
                {roster.map(s => <option key={s.id} value={s.id}>{s.username}</option>)}
              </select>
            ))}
          </div>
        )}
      </div>

      <div className="gr-controls">
        <button className="gr-btn" onClick={() => { setPlaying(false); setStep(0); }} title="Back to start"><RotateCcw size={16} /></button>
        <button className="gr-btn" onClick={() => { setPlaying(false); setStep(s => Math.max(0, s - 1)); }} disabled={step === 0} title="Previous attempt"><ChevronLeft size={18} /></button>
        <button className="gr-btn gr-play" onClick={() => { if (step >= maxStep) setStep(0); setPlaying(p => !p); }} disabled={maxStep === 0}>
          {playing ? <><Pause size={16} /> Pause</> : <><Play size={16} /> Play journey</>}
        </button>
        <button className="gr-btn" onClick={() => { setPlaying(false); setStep(s => Math.min(maxStep, s + 1)); }} disabled={step >= maxStep} title="Next attempt"><ChevronRight size={18} /></button>
        <button className="gr-btn" onClick={() => { setPlaying(false); setStep(maxStep); }} disabled={step >= maxStep} title="Latest"><SkipForward size={16} /></button>
        <input
          className="gr-slider"
          type="range"
          min={0}
          max={maxStep}
          value={step}
          onChange={e => { setPlaying(false); setStep(+e.target.value); }}
          disabled={maxStep === 0}
        />
        <span className="gr-step-text">{step === 0 ? 'Start' : `Attempt ${step} of ${maxStep}`}</span>
        <button className={`gr-btn gr-live ${live ? 'on' : ''}`} onClick={() => setLive(l => !l)} title="Watch for new attempts">
          <Radio size={16} /> {live ? 'Live: watching' : 'Go live'}
        </button>
      </div>

      {toast && <div className="gr-toast">{toast}</div>}

      {students.length === 0 ? (
        <div className="card gr-empty">{mode === 'teacher' ? 'Choose a student to replay.' : 'Loading your history…'}</div>
      ) : students.every(s => s.frames.length <= 1) ? (
        <div className="card gr-empty">
          No submitted quizzes yet. Take a practice quiz, then come back (or turn on <b>Go live</b> and keep this tab open).
        </div>
      ) : (
        <div className={`gr-grid ${compare ? 'two' : ''}`}>
          {students.map(s => (
            <StudentReplay
              key={s.id}
              data={s}
              step={step}
              nodes={graph.nodes}
              edges={graph.edges}
              onPick={i => { setPlaying(false); setStep(i); }}
            />
          ))}
        </div>
      )}

      <div className="gr-legend">
        <span><i className="dot none" /> Not assessed</span>
        <span><i className="dot weak" /> Weak (&lt; 50%)</span>
        <span><i className="dot progressing" /> Progressing (50–95%)</span>
        <span><i className="dot mastered" /> Mastered (≥ 95%)</span>
        <span><i className="line gap" /> Prerequisite gap (&lt; 60%)</span>
        <span><i className="line unassessed" /> Prerequisite not assessed</span>
        <span><i className="line ok" /> Prerequisite in place</span>
        <span>⛔ Topic blocked by a gap</span>
      </div>
    </div>
  );
};
