/**
 * Demo students for the knowledge-graph replay and the "two students" video.
 *
 *   npx ts-node scripts/seed_replay_students.ts
 *
 * Needs the backend (:5000) and ML engine (:8080) running (Ollama is not used).
 *
 * Every answer goes through the real HTTP API (adaptive quizzes, one question at
 * a time), so θ, BKT topic/concept mastery and the mastery history are produced
 * by the real engines. The database is used directly only to delete the two
 * demo students on re-run and to backdate their attempts so the history spreads
 * over several days. Nothing else is touched.
 *
 * Student A: weak on the prerequisite (Electric Current), tries Ohm's Law anyway,
 *            is sent back to Electric Current, improves but not enough yet.
 * Student B: secure on Electric Current, moves on through Magnetism.
 * On camera, both then take the Ohm's Law adaptive quiz live.
 */
import prisma from '../src/config/db';

const API = process.env.API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Synapse@2026';
const DAY = 24 * 3600 * 1000;

const EC = 'Electric Current and Potential Difference';
const OHM = "Ohm's Law and Resistance";
const MF = 'Magnetic Field and Field Lines';
const MFC = 'Magnetic Field due to a Current-Carrying Conductor';

interface Step { topic: string; knowsUpTo: number; daysAgo: number }
interface Persona { username: string; email: string; secs: [number, number]; learned: string[]; steps: Step[] }

const PERSONAS: Persona[] = [
  {
    username: 'student_a', email: 'student_a@synapse.demo', secs: [45, 80],
    learned: [EC, OHM, MF, MFC],
    steps: [
      { topic: EC, knowsUpTo: -0.9, daysAgo: 6 },
      { topic: OHM, knowsUpTo: -1.2, daysAgo: 4 },
      { topic: EC, knowsUpTo: 0.1, daysAgo: 2 },
    ],
  },
  {
    username: 'student_b', email: 'student_b@synapse.demo', secs: [18, 40],
    learned: [EC, OHM, MF, MFC],
    steps: [
      { topic: EC, knowsUpTo: 1.4, daysAgo: 6 },
      { topic: MF, knowsUpTo: 1.4, daysAgo: 4 },
      { topic: MFC, knowsUpTo: 1.6, daysAgo: 2 },
    ],
  },
];

async function api<T = any>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : (undefined as T);
}

const topicByName = async (name: string) => {
  const t = await prisma.topic.findFirst({ where: { name } });
  if (!t) throw new Error(`Topic not found: ${name}`);
  return t;
};

async function adaptiveAttempt(p: Persona, token: string, s: Step) {
  const topic = await topicByName(s.topic);
  const quiz = await prisma.quiz.findFirstOrThrow({ where: { topicId: topic.id, adaptive: true, isActive: true } });
  const start = await api<any>('POST', '/attempts/start', token, { quizId: quiz.id });
  const attemptId: string = start.attempt.id;
  let state = start.adaptiveState;
  let n = 0, correct = 0;
  while (state && !state.done && state.question) {
    const q = await prisma.question.findUniqueOrThrow({ where: { id: state.question.id } });
    const knows = (q.irtB ?? 0) < s.knowsUpTo;
    const wrong = ['A', 'B', 'C', 'D'].find(o => o !== q.correctAnswer)!;
    const [lo, hi] = p.secs;
    state = await api('POST', `/attempts/${attemptId}/answer`, token, {
      questionId: q.id, selectedAnswer: knows ? q.correctAnswer : wrong, timeSpent: lo + ((n * 7) % (hi - lo)), answerChanges: 0,
    });
    n++; if (knows) correct++;
  }
  await api('POST', `/attempts/${attemptId}/submit`, token, {});

  const at = new Date(Date.now() - s.daysAgo * DAY);
  await prisma.quizAttempt.update({ where: { id: attemptId }, data: { startedAt: new Date(at.getTime() - 9 * 60_000), submittedAt: at, createdAt: at } });
  await prisma.topicMasteryEvent.updateMany({ where: { quizAttemptId: attemptId }, data: { createdAt: at } });
  await prisma.conceptMasteryEvent.updateMany({ where: { quizAttemptId: attemptId }, data: { createdAt: at } });

  const ev = await prisma.topicMasteryEvent.findFirst({ where: { quizAttemptId: attemptId, topicId: topic.id } });
  console.log(`  ${s.topic}: ${correct}/${n} correct, BKT ${pct(ev?.pKnownBefore)} → ${pct(ev?.pKnownAfter)}`);
}

const pct = (x?: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);

async function main() {
  const old = await prisma.user.findMany({ where: { username: { in: PERSONAS.map(p => p.username) } } });
  if (old.length) {
    await prisma.user.deleteMany({ where: { id: { in: old.map(u => u.id) } } }); // cascades their attempts, mastery, chat
    console.log(`Deleted previous ${old.map(u => u.username).join(', ')}`);
  }

  for (const p of PERSONAS) {
    console.log(`\n${p.username}`);
    await api('POST', '/auth/signup', undefined, { username: p.username, email: p.email, password: PASSWORD, role: 'STUDENT' });
    const { token } = await api<{ token: string }>('POST', '/auth/login', undefined, { loginIdentifier: p.username, password: PASSWORD });
    for (const name of p.learned) await api('POST', `/study/${(await topicByName(name)).id}/learn-viewed`, token, {});
    for (const s of p.steps) await adaptiveAttempt(p, token, s);
    const u = await prisma.user.findUniqueOrThrow({ where: { username: p.username } });
    console.log(`  θ = ${u.theta.toFixed(2)} (SE ${u.thetaSe.toFixed(2)})`);
  }
  console.log(`\nLogin: student_a / student_b, password ${PASSWORD}`);
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
