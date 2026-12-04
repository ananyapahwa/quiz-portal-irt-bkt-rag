# Synapse — video narration script

**Length:** about 9 minutes (about 1,300 spoken words at a calm pace).
**Format:** each scene lists what's **on screen**, the **actions** in [brackets], then the words to say.
**Numbers:** every number in the simulation scenes is exactly what `/simulation` shows.

**Before recording**
- Open `http://localhost:5173/simulation` in a 1920×1080 browser window in full screen (F11), with the **Electricity** view selected.
- Step with the arrow keys rather than autoplay. **M** toggles the maths and **★ key moment** jumps to Q6.
- Prepare 4 slides: title, architecture, the IRT curve, and results.
- Log in to the portal as a student and as a teacher who already have quiz data (for scene 7).

---

## 1 · Cold open (0:00–0:30)

**On screen:** simulation, **Compare A vs B**. [Press ★ key moment.]

Two students. Same quiz. Same question on Ohm's Law, and both get it wrong.

A normal quiz portal marks both answers wrong and moves on. Our system, Synapse, gives them different help. For Student A, the real problem is two steps back, in Potential Difference. For Student B, the foundations are solid, and it was a slip in Ohm's Law itself.

In this video I'll show how it reaches those two different answers, and the maths behind it.

## 2 · The problem (0:30–1:05)

**On screen:** title slide, or the portal's student dashboard.

A score tells you how many questions a student got wrong. It doesn't tell you *why*.

Synapse is an adaptive learning platform for Class 10 Physics that tries to answer the *why*. It combines three ideas. Item Response Theory estimates how able a student is. Bayesian Knowledge Tracing tracks what they know, concept by concept. And a knowledge graph of prerequisites, together with a tutor grounded in the NCERT textbook, turns that into the next thing the student should study.

## 3 · Architecture (1:05–1:45)

**On screen:** architecture slide: React portal → Express + Prisma → Python ML engine (IRT · BKT · RAG with ChromaDB + Llama 3.1).

Here's how it fits together. Students use a React portal. An Express and Prisma backend stores every answer, every concept's mastery and the prerequisite graph.

After each quiz, the answers go to a Python ML engine. It runs IRT and BKT and sends back the updated ability and mastery. When a student needs help, the RAG tutor retrieves textbook passages for exactly the concepts that are weak, and uses a local language model, Llama 3.1, to explain them.

*(Optional, if this is a team project:)* [Teammate's name] built the portal and backend; I built the IRT, BKT and tutor engines.

## 4 · The maths, part 1: ability (IRT) (1:45–2:45)

**On screen:** IRT slide: the formula, an S-curve for the Ohm's Law item (a = 1.25, b ≈ 0, c = 0.25), with dots for Student A (θ = −0.4) and Student B (θ = 0.9).

First, ability. In Item Response Theory, every question has a difficulty, *b*, and a discrimination, *a*: how sharply it separates stronger students from weaker ones. Every student has an ability, *theta*.

The chance of a correct answer follows this S-shaped curve:

> P(correct) = c + (1 − c) / (1 + e^(−a(θ − b)))

The *c* is a guessing floor. With four options, even a student who knows nothing gets about a quarter right.

Take the Ohm's Law question from the opening. Its difficulty is about zero and its discrimination is 1.25. Student A has a theta of minus 0.4, so the model gives A a 54% chance. Student B has a theta of 0.9, which gives an 82% chance. So when B gets it wrong, that's more surprising, and the system takes that into account.

After each quiz, theta is re-estimated from all the answers using Bayesian expected a posteriori estimation, or EAP. It also gives a standard error, which shrinks as more evidence comes in.

## 5 · The maths, part 2: mastery (BKT) (2:45–3:50)

**On screen:** simulation, **Student A** view, Q6, maths on. [Click Student A, press ★ key moment, press M.]

Theta is one number for the whole student. To find out *which concept* is the problem, we need Bayesian Knowledge Tracing.

For every concept, BKT keeps one probability: the chance the student has mastered it. After every answer, it updates that probability with Bayes' rule.

Two numbers drive the update. *Guess*: the chance of getting the question right without knowing the concept. *Slip*: the chance of getting it wrong despite knowing it.

Here's our change to classic BKT. Guess and slip aren't fixed constants. They come from each question's IRT curve, evaluated one unit below and one unit above the student's theta. So missing a hard question costs less mastery than missing an easy one.

Here it is on screen. [Point at the maths box.] Student A's mastery of Ohm's Law starts at 38%. That's a prior predicted from theta, because this is the first time the concept is tested. Guess is 0.36, and slip is 0.24. A answers wrong. Bayes' rule gives 0.38 times 0.24, divided by that plus 0.62 times 0.64. That's 19%. Mastery has halved. Every number on this screen is exactly what our Python engine produces.

Between quizzes, a learning step adds a little mastery for the studying the student has done in the meantime. A concept counts as mastered at 95%.

## 6 · The simulation (3:50–6:50)

### 6a · The graph (3:50–4:20)

**On screen:** [Click **Compare A vs B**, then press ⏮ to go back to the start.]

This is the knowledge graph: 32 Electricity concepts from the NCERT chapter. Each arrow runs from a prerequisite to the concept that builds on it, so foundations are on the left and advanced topics on the right.

Colour is mastery: red is weak, green is mastered, and grey means not tested yet. Both students take the same ten-question quiz, and the questions are real, calibrated items from our question bank.

### 6b · A correct answer (4:20–4:45)

**On screen:** [→ to Q1.]

Question 1, Electric Charge. Both students get it right. But look at how much each one changes. A goes from 61% to 71%. B goes from 85% to 88%. This question is easy for B, so a correct answer tells us very little about them.

### 6c · A starts to struggle (4:45–5:10)

**On screen:** [→ through Q3, Q4, Q5.]

Now Student A starts to struggle. A misses one question on Electric Current and both questions on Potential Difference, which falls to 9%. B gets all of them right.

### 6d · The key moment (5:10–6:00)

**On screen:** [→ to Q6. Pause here.]

Question 6 is the key moment. Both students miss the same Ohm's Law question.

Now the knowledge graph does its job. Starting from Ohm's Law, the system walks every arrow backwards and checks the mastery of each prerequisite against a 60% line.

[Point at the left graph.] For Student A, the walk turns red. Potential Difference is at 9% and Electric Current is at 39%. The weakest one is marked as the root cause, and the learning path is Potential Difference, then Electric Current, then Ohm's Law.

[Point at the right graph.] For Student B, the same walk is green: all three prerequisites are above 80%. So the diagnosis is a slip in Ohm's Law itself.

The tutor adapts as well. Student A gets a worked example, plus a refresher on the two weak prerequisites. Student B has a higher ability, so B gets a principle-first explanation. In both cases, the tutor retrieves only the NCERT passages for those concepts.

### 6e · What-if (6:00–6:20)

**On screen:** [Click **⇄ flip answer** on Student A, then click it again to undo.]

This isn't a recording. If I flip Student A's answer to correct, everything after it is recomputed. Ohm's Law rises to 56%, and there's nothing to trace. Any "what if" can be tested live.

### 6f · End of Quiz 1 (6:20–6:35)

**On screen:** [→ to the θ step after Q10.]

When the quiz is submitted, theta is re-estimated from every answer. Student A drops from minus 0.40 to minus 0.83. Student B rises from 0.90 to 1.07.

### 6g · Quiz 2 (6:35–6:50)

**On screen:** [→ through Quiz 2, or jump to its last step.]

In the second quiz, each student follows their own path. A practises Potential Difference first. The learning step lifts it from 9% to 19%, and two correct answers take it to 45%. Ohm's Law recovers from 9% to 49%, and A's theta rises back to minus 0.22. B revises Ohm's Law, up to 64%, and moves on to new concepts such as Electric Power.

## 7 · The real portal (6:50–7:35)

**On screen:** student **Skill Tree** → **AI Tutor** → teacher **Knowledge Graph**.

Everything in the simulation runs inside the real portal. Students see their own Skill Tree, coloured by BKT mastery, and a recommended next step from the same learning-path logic. The AI tutor page answers questions grounded in NCERT. Teachers see the full class knowledge graph, coloured by average mastery, so they can spot a weak prerequisite across the whole class.

## 8 · Evidence (7:35–8:20)

**On screen:** results slide with four numbers.

How do we know it works? We tested it in simulation, on our real 176-question bank.

Choosing questions adaptively estimates ability better than choosing them at random. After ten questions, the correlation with true ability is 0.84, against 0.77.

Taking guess and slip from the IRT curve reduced BKT's calibration error from 0.145 to 0.042. It also cut the share of weak students wrongly marked as mastered from 17% to 5%.

And tracking mastery per concept, rather than per topic, can rank a student's weak concepts within a topic. That correlation is 0.2 to 0.4 after one short quiz. Topic-level tracking can't do it at all.

## 9 · Limitations (8:20–8:50)

**On screen:** limitations slide (three bullets).

Three limitations. First, these results come from simulations, not real classrooms. The questions are real, but there's no real response data on them yet, and collecting it is the next step. Second, mapping Bloom's level to difficulty is an assumption we haven't validated yet. Third, some ideas didn't help: seeding BKT from IRT, and clustering students, gave no measurable gain in simulation. We report that rather than hide it.

## 10 · Close (8:50–9:05)

**On screen:** [Go back to the simulation and press ★ key moment, in Compare view.]

Back to where we started: two students, the same wrong answer, and two different diagnoses. That's the point of Synapse. It treats a mistake as evidence about where a student's understanding breaks, not just as a mark to subtract. Thank you.
