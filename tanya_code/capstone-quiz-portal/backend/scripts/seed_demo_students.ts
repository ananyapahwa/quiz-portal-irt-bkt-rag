/**
 * Demo seed for the "two students, same mistake, different tutoring" video.
 *
 *   npx ts-node scripts/seed_demo_students.ts             # (re)create both students + history
 *   npx ts-node scripts/seed_demo_students.ts --rehearse  # also take the demo quiz as both,
 *                                                          # print the tutor feedback, then re-seed
 *
 * Needs the backend (:5000), ML engine (:8080) and Ollama running.
 *
 * Everything a student does goes through the real HTTP API, so θ, BKT topic and
 * concept mastery and the tutor's context are produced by the real engines.
 * The database is used directly only to (1) create the fixed demo quiz,
 * (2) delete the demo students on re-run and (3) backdate their history.
 *
 * Re-running deletes and recreates student_a / student_b (and everything they
 * did). Nothing else in the database is touched.
 */
import prisma from '../src/config/db';

const API = process.env.API_URL || 'http://localhost:5000/api';
const PASSWORD = 'Synapse@2026';
const DEMO_QUIZ_TITLE = "Ohm's Law — Practice Set";
const PREREQ_TOPIC = 'Electric Current and Potential Difference';
const TARGET_TOPIC = "Ohm's Law and Resistance";
const DAY = 24 * 3600 * 1000;

interface Persona {
  username: string;
  email: string;
  label: string;
  /** history policy on the prerequisite topic: does this student answer the item correctly? */
  knows: (concept: string, b: number) => boolean;
  secondsPerQuestion: [number, number];
}

const PERSONAS: Persona[] = [
  // A: never understood Electric Current (E02) or Potential Difference (E08); gets only easy items elsewhere.
  { username: 'student_a', email: 'student_a@synapse.demo', label: 'Student A',
    knows: (c, b) => c !== 'E02' && c !== 'E08' && b < -0.5, secondsPerQuestion: [45, 80] },
  // B: solid; misses only the hardest Electric Current item.
  { username: 'student_b', email: 'student_b@synapse.demo', label: 'Student B',
    knows: (c, b) => !(c === 'E02' && b > 1.5), secondsPerQuestion: [18, 40] },
];

/** The fixed demo quiz, in order: bank question id prefix + what each student picks on camera. */
const DEMO_QUESTIONS: { idPrefix: string; a: string; b: string }[] = [
  { idPrefix: '36822e3f', a: 'A', b: 'C' }, // PD doubled → current?          (correct C)
  { idPrefix: 'c36e9cb7', a: 'D', b: 'D' }, // 12 V across 4 Ω → current?     (correct B) ★ both wrong, same option
  { idPrefix: '58364dc2', a: 'A', b: 'A' }, // One ohm is equal to            (correct A)
  { idPrefix: 'b44d2507', a: 'C', b: 'A' }, // length doubled → resistance?   (correct A)
  { idPrefix: '74c0b802', a: 'C', b: 'B' }, // bulb 0.5 A, 220 V → R?          (correct B)
  { idPrefix: '9d959411', a: 'D', b: 'D' }, // why nichrome?                  (correct D)
];

// ── HTTP helpers ─────────────────────────────────────────────────────────────
async function api<T = any>(method: string, path: string, token?: string, body?: unknown, timeoutMs = 120_000): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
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

// ── Setup ────────────────────────────────────────────────────────────────────
async function deleteDemoStudents() {
  const users = await prisma.user.findMany({ where: { username: { in: PERSONAS.map(p => p.username) } } });
  if (users.length) {
    await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } }); // cascades attempts, mastery, chat
    console.log(`Deleted previous demo students: ${users.map(u => u.username).join(', ')}`);
  }
}

async function ensureDemoQuiz() {
  const topic = await topicByName(TARGET_TOPIC);
  const existing = await prisma.quiz.findFirst({ where: { title: DEMO_QUIZ_TITLE, topicId: topic.id } });
  if (existing) return existing;

  const source = await prisma.question.findMany({
    where: { quiz: { topicId: topic.id, adaptive: true } },
    include: { concepts: true },
  });
  const quiz = await prisma.quiz.create({
    data: {
      title: DEMO_QUIZ_TITLE,
      description: 'Fixed set of six Ohm\'s Law questions: everyone gets the same questions in the same order.',
      topicId: topic.id, duration: 600, isActive: true, shuffle: false, adaptive: false, difficulty: 'MEDIUM',
    },
  });
  for (const [i, d] of DEMO_QUESTIONS.entries()) {
    const q = source.find(s => s.id.startsWith(d.idPrefix));
    if (!q) throw new Error(`Bank question ${d.idPrefix} not found in ${TARGET_TOPIC}`);
    await prisma.question.create({
      data: {
        quizId: quiz.id, text: q.text, optionA: q.optionA, optionB: q.optionB, optionC: q.optionC, optionD: q.optionD,
        correctAnswer: q.correctAnswer, imageUrl: q.imageUrl, difficulty: q.difficulty, irtA: q.irtA, irtB: q.irtB, irtC: q.irtC,
        explanation: q.explanation, bankQuestionId: q.bankQuestionId || q.id,
        createdAt: new Date(Date.now() + i * 1000), // keeps the order stable
        concepts: { create: q.concepts.map(c => ({ conceptId: c.conceptId, isPrimary: c.isPrimary })) },
      },
    });
  }
  console.log(`Created fixed demo quiz "${DEMO_QUIZ_TITLE}" (${DEMO_QUESTIONS.length} questions)`);
  return quiz;
}

async function createStudent(p: Persona) {
  await api('POST', '/auth/signup', undefined, { username: p.username, email: p.email, password: PASSWORD, role: 'STUDENT' });
  const login = await api<{ token: string }>('POST', '/auth/login', undefined, { loginIdentifier: p.username, password: PASSWORD });
  for (const name of [PREREQ_TOPIC, TARGET_TOPIC]) {
    await api('POST', `/study/${(await topicByName(name)).id}/learn-viewed`, login.token, {});
  }
  return login.token;
}

/** One adaptive attempt on the prerequisite topic, answered by the persona's policy. */
async function adaptiveAttempt(p: Persona, token: string, quizId: string, daysAgo: number) {
  const start = await api<any>('POST', '/attempts/start', token, { quizId });
  const attemptId: string = start.attempt.id;
  let state = start.adaptiveState;
  let i = 0;
  while (state && !state.done && state.question) {
    const q = await prisma.question.findUniqueOrThrow({
      where: { id: state.question.id },
      include: { concepts: { where: { isPrimary: true }, include: { concept: true } } },
    });
    const knows = p.knows(q.concepts[0]?.concept.code ?? '', q.irtB ?? 0);
    const wrong = ['A', 'B', 'C', 'D'].find(o => o !== q.correctAnswer)!;
    const [lo, hi] = p.secondsPerQuestion;
    state = await api('POST', `/attempts/${attemptId}/answer`, token, {
      questionId: q.id, selectedAnswer: knows ? q.correctAnswer : wrong, timeSpent: lo + ((i * 7) % (hi - lo)), answerChanges: 0,
    });
    i++;
  }
  await api('POST', `/attempts/${attemptId}/submit`, token, {});

  // Backdate so dashboards show a history rather than everything "just now".
  const at = new Date(Date.now() - daysAgo * DAY);
  await prisma.quizAttempt.update({ where: { id: attemptId }, data: { startedAt: new Date(at.getTime() - 9 * 60_000), submittedAt: at, createdAt: at } });
  await prisma.topicMasteryEvent.updateMany({ where: { quizAttemptId: attemptId }, data: { createdAt: at } });
  await prisma.conceptMasteryEvent.updateMany({ where: { quizAttemptId: attemptId }, data: { createdAt: at } });
  return i;
}

async function summary(p: Persona) {
  const u = await prisma.user.findUniqueOrThrow({ where: { username: p.username } });
  const pre = await topicByName(PREREQ_TOPIC);
  const tm = await prisma.topicMastery.findFirst({ where: { userId: u.id, topicId: pre.id } });
  const cms = await prisma.conceptMastery.findMany({ where: { userId: u.id }, include: { concept: true } });
  return {
    student: p.label, username: p.username, theta: +u.theta.toFixed(2), thetaSe: +u.thetaSe.toFixed(2),
    prereqTopicMastery: tm ? +tm.pKnown.toFixed(2) : null,
    concepts: Object.fromEntries(cms.map(c => [c.concept.code, +c.pKnown.toFixed(2)])),
  };
}

async function seed() {
  await deleteDemoStudents();
  const demoQuiz = await ensureDemoQuiz();
  const preQuiz = await prisma.quiz.findFirstOrThrow({ where: { topic: { name: PREREQ_TOPIC }, adaptive: true } });
  const tokens: Record<string, string> = {};
  for (const p of PERSONAS) {
    tokens[p.username] = await createStudent(p);
    const n1 = await adaptiveAttempt(p, tokens[p.username], preQuiz.id, 4);
    const n2 = await adaptiveAttempt(p, tokens[p.username], preQuiz.id, 2);
    console.log(`${p.label}: 2 adaptive attempts on "${PREREQ_TOPIC}" (${n1} + ${n2} questions)`);
  }
  for (const p of PERSONAS) console.log(JSON.stringify(await summary(p)));
  return { demoQuiz, tokens };
}

// ── Rehearsal: take the demo quiz exactly as planned for the video ──────────
async function rehearse(demoQuizId: string, tokens: Record<string, string>) {
  const out: any = {};
  const target = await topicByName(TARGET_TOPIC);
  const src = await prisma.question.findMany({ where: { quiz: { topicId: target.id, adaptive: true } } });
  const sourceText: Record<string, string> = Object.fromEntries(
    DEMO_QUESTIONS.map(d => [d.idPrefix, src.find(s => s.id.startsWith(d.idPrefix))!.text]));
  for (const p of PERSONAS) {
    const token = tokens[p.username];
    const start = await api<any>('POST', '/attempts/start', token, { quizId: demoQuizId });
    const attemptId = start.attempt.id;
    const questions: any[] = start.attempt.quiz.questions;
    const responses: Record<string, any> = {};
    for (const q of questions) {
      const plan = DEMO_QUESTIONS.find(d => sourceText[d.idPrefix] === q.text);
      if (!plan) throw new Error(`No plan for demo question: ${q.text}`);
      responses[q.id] = { selectedAnswer: p.username === 'student_a' ? plan.a : plan.b, timeSpent: 40, answerChanges: 0 };
    }
    const sub = await api<any>('POST', `/attempts/${attemptId}/submit`, token, { responses });
    console.log(`${p.label}: submitted, θ ${sub.adaptiveUpdate?.thetaBefore} → ${sub.adaptiveUpdate?.thetaAfter}, IRT mastery ${sub.adaptiveUpdate?.masteryProbability}`);
    const t0 = Date.now();
    const ev = await api<any>('GET', `/attempts/${attemptId}/evaluations`, token, undefined, 20 * 60_000);
    console.log(`${p.label}: tutor feedback in ${Math.round((Date.now() - t0) / 1000)} s`);
    out[p.username] = { questions: questions.map(q => ({ id: q.id, text: q.text, picked: responses[q.id].selectedAnswer })), update: sub.adaptiveUpdate, evaluations: ev.evaluations };
  }
  const file = process.env.REHEARSAL_OUT || '/tmp/demo_rehearsal.json';
  require('fs').writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Rehearsal output → ${file}`);
}

async function main() {
  const { demoQuiz, tokens } = await seed();
  if (process.argv.includes('--rehearse')) {
    await rehearse(demoQuiz.id, tokens);
    console.log('\nRe-seeding fresh students for the real take (the tutor cache stays warm)…');
    await seed();
  }
  console.log(`\nLogin: student_a / student_b, password ${PASSWORD}`);
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
