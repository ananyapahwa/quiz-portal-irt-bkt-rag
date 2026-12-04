import {
  type Answer, type GraphData, type Mastery, type StepMath, type Trace,
  eapTheta, runAttempt, traceLearningPath, tutorProfile,
} from './engine';
import type { StudentScript } from './scenario';

export interface StudentFrame {
  answer?: Answer;
  math?: StepMath;
  mastery: Mastery;
  theta: number;
  se: number;
  thetaBefore?: number; // set on the end-of-quiz frame
  trace?: Trace; // after a wrong answer
  tutor?: ReturnType<typeof tutorProfile>;
}

export interface Frame {
  kind: 'intro' | 'answer' | 'end';
  attempt: number;
  attemptLabel: string;
  q: number; // question index within the attempt (answer frames)
  students: Record<'A' | 'B', StudentFrame>;
}

export function buildTimeline(data: GraphData, scripts: StudentScript[]): Frame[] {
  const perStudent = scripts.map(s => {
    const frames: StudentFrame[][] = [];
    let mastery: Mastery = {};
    let theta = s.theta0, se = s.se0;
    s.attempts.forEach(att => {
      const steps = runAttempt(theta, mastery, att.answers); // θ from before the attempt
      const fr: StudentFrame[] = steps.map((st, i) => {
        const ans = att.answers[i];
        const f: StudentFrame = { answer: ans, math: st.math, mastery: st.mastery, theta, se };
        if (!ans.correct) {
          const trace = traceLearningPath(ans.concept, data.edges, st.mastery);
          f.trace = trace;
          f.tutor = tutorProfile(theta, se, st.math.pAfter, trace.upstream.filter(u => u.isGap && u.mastery !== null).map(u => u.code));
        }
        return f;
      });
      mastery = steps[steps.length - 1].mastery;
      const next = eapTheta(theta, se, att.answers);
      fr.push({ mastery, theta: next.theta, se: next.se, thetaBefore: theta });
      theta = next.theta; se = next.se;
      frames.push(fr);
    });
    return { s, frames };
  });

  const timeline: Frame[] = [{
    kind: 'intro', attempt: 0, attemptLabel: scripts[0].attempts[0].label, q: -1,
    students: Object.fromEntries(scripts.map(s => [s.id, { mastery: {}, theta: s.theta0, se: s.se0 }])) as Frame['students'],
  }];
  scripts[0].attempts.forEach((att, ai) => {
    const n = Math.max(...perStudent.map(p => p.frames[ai].length));
    for (let i = 0; i < n; i++) {
      const isEnd = i === n - 1;
      timeline.push({
        kind: isEnd ? 'end' : 'answer', attempt: ai, attemptLabel: att.label, q: isEnd ? -1 : i,
        students: Object.fromEntries(perStudent.map(p => [p.s.id, p.frames[ai][Math.min(i, p.frames[ai].length - 1)]])) as Frame['students'],
      });
    }
  });
  return timeline;
}
