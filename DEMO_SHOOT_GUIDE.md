# Demo shoot guide: Knowledge Graph Replay and two students

## Accounts

| Who | Login | Password |
|---|---|---|
| Student A (struggling) | `student_a` | `Synapse@2026` |
| Student B (strong) | `student_b` | `Synapse@2026` |
| Teacher | your existing teacher account | (yours) |

Reset both students at any time (deletes and re-creates only these two; takes about a minute):

```bash
cd tanya_code/capstone-quiz-portal/backend
npx ts-node scripts/seed_replay_students.ts
```

Needs the backend (:5000) and ML engine (:8080) running. Ollama is not needed for seeding.
Database backup taken before seeding: `backend/prisma/dev.db.bak-before-replay-seed-1803`.

## What is already in their history (real engine output, backdated over 6 days)

| Step | Student A | Student B |
|---|---|---|
| 1 | Electric Current quiz: 4/12, mastery **64% → 0%** | Electric Current quiz: 10/12, mastery **34% → 100%** |
| 2 | Ohm's Law quiz: 2/12, **34% → 0%**. Ohm's Law is now **blocked** (red arrow from Electric Current) and the graph says **STUDY FIRST: Electric Current** | Magnetic Field quiz: 10/12, **64% → 96%**. Green arrow: prerequisite in place |
| 3 | Goes back to Electric Current: 2/12, **0% → 10%**. Better, but still under 60%, so Ohm's Law stays blocked | Magnetic Field due to a Conductor: 8/9, **65% → 97%**. Two green prerequisite arrows |
| Engine's next quiz | **Electric Current** ("it's a prerequisite gap for Ohm's Law") | A new topic (Human Eye), because everything started is in place |
| θ (ability) | about −1.9 | about +1.8 |

Numbers can shift by a few % after a reset (the adaptive quiz picks randomly among the 3 best questions).

## Where the replay is

- Student: sidebar → **Graph Replay** (`/student/graph-replay`)
- Teacher: sidebar → **Graph Replay** (`/teacher/graph-replay`). The first dropdown chooses a student, the second **compares** two side by side. student_a and student_b are preselected.

Controls: **Play journey** (one attempt every 2.6 s), ◀ ▶ step, slider, ⏭ latest, **Go live** (re-reads every 4 s and animates any new attempt in).

What the panel sees on the graph:
- **Ring colour and %**: BKT mastery (grey = not assessed, red < 50%, amber 50–95%, green ≥ 95%).
- **▲/▼ badge**: change from this attempt.
- **Red flowing arrow**: prerequisite gap (< 60%, the same cut the RAG tutor and learning path use). **Amber dotted**: prerequisite not assessed. **Green**: prerequisite in place.
- **⛔**: topic blocked by a gap. **STUDY FIRST** (amber halo): weakest gap. **NEXT QUIZ** (blue halo, latest step only): the real recommendation from `/next-quiz`.
- The caption under the graph is generated from the data for every step.

## Shot list

**Clip 1: teacher compare replay (best single clip).** Log in as the teacher, open Graph Replay, A and B are side by side. Press **Play journey**.
Say: *"Same platform, two students. After step 2, A's Ohm's Law is blocked: the red arrow shows the prerequisite gap, so the portal sends A back to Electric Current. B's prerequisites are green, so B moves on to Magnetism."*

**Clip 2: live update.** You need two separate browser sessions, because logging in as one user logs the other out in the same browser:
- Normal Chrome window: teacher, Graph Replay, compare A vs B, press **⏭** then **Go live**.
- Incognito window (or Safari): log in as a student and take the **Ohm's Law and Resistance** quiz (My Modules → Electricity → Ohm's Law → **Practice**) using the key below.
- On submit, the teacher window shows "New attempt from student_a…" and animates attempt 4 in. Record the teacher window.
- Students can do the same on their own Graph Replay page with **Go live**.

**Clip 3: the quiz result and tutor.** After submitting, open the results page. A's explanation of the 12 V / 4 Ω mistake starts with a refresher on Electric Current (weak prerequisite). B's goes straight to the principle. Restart the Mac and close other apps first: an uncached explanation can take 30 s (B) to several minutes (A) on 16 GB.
For a guaranteed side-by-side, ask the **AI Tutor** the same question as both students: *"Why is the current 3 A and not 48 A when 12 V is across 4 Ω?"*

**Clip 4: what's next.** Dashboard: the **Recommended next** card and **Learning path** for A vs B.

## Answer key: Ohm's Law adaptive quiz (live on camera)

The quiz is adaptive (6–12 questions), so each student sees a different subset in a different order. Find each question by its first words. The **Level** badge is shown on screen.

- **Student A** gets only the two most basic facts right (#1 and #4) and picks the wrong option on everything else.
- **Student B** gets everything right **except the trap ★** (12 V across 4 Ω → picks 48 A), so both make the same mistake if it appears, and the tutor explains it differently.

| # | Level | Question starts with… | Correct | **A picks** | **B picks** |
|---|---|---|---|---|---|
| 1 | Easy | According to Ohm's law, at constant temperature the potential … | B (Directly proportional to) | B (Directly proportional to) ✓ | B (Directly proportional to) ✓ |
| 2 | Easy | What is the SI unit of resistivity? | D (Ohm metre (Ω m)) | A (Ohm per metre (Ω/m)) ✗ | D (Ohm metre (Ω m)) ✓ |
| 3 | Easy | Which device is used to change the current in a circuit withou… | B (Rheostat) | A (Voltmeter) ✗ | B (Rheostat) ✓ |
| 4 | Easy | One ohm is equal to: | A (One volt per ampere) | A (One volt per ampere) ✓ | A (One volt per ampere) ✓ |
| 5 | Easy | For an ohmic conductor, a graph is drawn with potential differ… | A (Resistance) | B (Charge) ✗ | A (Resistance) ✓ |
| 6 | Easy | Two wires are made of the same metal and have the same length,… | C (It is lower) | A (It is zero) ✗ | C (It is lower) ✓ |
| 7 | Easy | Which of these materials has the highest resistivity? | A (Nichrome) | B (Copper) ✗ | A (Nichrome) ✓ |
| 8 | Medium | Why are alloys such as nichrome used in the heating elements o… | D (They have high resistivi) | A (They have a low melting ) ✗ | D (They have high resistivi) ✓ |
| 9 | Medium | At constant temperature, the potential difference across a res… | C (It doubles) | A (It halves) ✗ | C (It doubles) ✓ |
| 10 | Medium | How does the resistivity of a metal change when its temperatur… | A (It increases) | B (It decreases) ✗ | A (It increases) ✓ |
| 11 | Medium | A potential difference of 12 V is applied across a 4 Ω resisto… | B (3 A) | D (48 A) ✗ | D (48 A) ✗ ★ |
| 12 | Medium | The length of a wire is doubled while its cross-sectional area… | A (It doubles) | B (It halves) ✗ | A (It doubles) ✓ |
| 13 | Medium | An electric bulb draws a current of 0.5 A from a 220 V supply.… | B (440 Ω) | A (0.0023 Ω) ✗ | B (440 Ω) ✓ |
| 14 | Medium | A current of 1.5 A flows through a 2 Ω resistor. What is the p… | B (3 V) | A (3.5 V) ✗ | B (3 V) ✓ |
| 15 | Medium | On a V–I graph (V on the y-axis), the line for resistor P is s… | D (P has a greater resistan) | A (Q has a greater resistan) ✗ | D (P has a greater resistan) ✓ |
| 16 | Medium | Wire A has length L and area A. Wire B is of the same material… | C (They are equal) | A (B has twice the resistan) ✗ | C (They are equal) ✓ |
| 17 | Hard | A copper wire is 10 m long with a cross-sectional area of 1.7 … | B (0.1 Ω) | A (0.01 Ω) ✗ | B (0.1 Ω) ✓ |
| 18 | Hard | A wire of resistance R is stretched uniformly until its length… | C (4R) | A (R/2) ✗ | C (4R) ✓ |
| 19 | Hard | A 20 Ω wire is cut into two equal halves, and the two halves a… | D (5 Ω) | A (20 Ω) ✗ | D (5 Ω) ✓ |
| 20 | Hard | The diameter of a wire is halved while its length and material… | D (It becomes four times) | A (It halves) ✗ | D (It becomes four times) ✓ |
| 21 | Hard | A student claims that a filament bulb obeys Ohm's law at all v… | C (The claim is wrong: the ) | A (The claim is right: ever) ✗ | C (The claim is wrong: the ) ✓ |
| 22 | Hard | A student finds that doubling the length of a wire doubles its… | C (Incorrect: resistivity i) | A (Correct: resistivity and) ✗ | C (Incorrect: resistivity i) ✓ |

After submitting, A's Ohm's Law stays low and blocked (Electric Current is still at about 10%). B's Ohm's Law goes green-ish, its prerequisite arrow is green, and B's next quiz moves on.

## Troubleshooting

- **Replay says "No submitted quizzes yet"**: reset with the seed command above.
- **Live doesn't update**: make sure **Go live** is red ("Live: watching") and the student actually pressed Submit.
- **Tutor takes minutes**: memory pressure (see the swap check: `sysctl vm.swapusage`). Restart, close other apps, keep only the portal tabs.
