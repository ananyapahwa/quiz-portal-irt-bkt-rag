# Shooting guide: two students, same mistake, different tutoring

This clip is recorded in the **real portal**, not the simulation. Both students take the same fixed 6-question Ohm's Law quiz and both get the key question wrong with the same option. The RAG tutor then explains it differently to each of them, because their ability (θ), their mastery and their prerequisite gaps are different.

---

## 1. Credentials

| | Username | Password | Who they are |
|---|---|---|---|
| **Student A** | `student_a` | `Synapse@2026` | Never understood Electric Current or Potential Difference. Low ability. |
| **Student B** | `student_b` | `Synapse@2026` | Strong foundations. High ability. |
| Teacher (existing) | `teacher` | *(your existing teacher password)* | For the class view at the end. |

The two students already have **two adaptive quizzes of history** on the prerequisite topic *Electric Current and Potential Difference*, taken "4 days ago" and "2 days ago". That history was produced by the real engines through the API, not typed into the database.

State after seeding (numbers vary slightly on each re-seed, because adaptive quizzes pick questions at random from the closest matches):

| | Student A | Student B |
|---|---|---|
| Ability θ | about −1.5 to −1.7 (foundational; the dashboard says "Beginning") | about +1.8 to +2.1 (advanced) |
| Prerequisite topic mastery (BKT) | about 1–4% → **gap** | about 99% → **solid** |
| Electric Current (E02) | about 3% | about 70–98% |
| Potential Difference (E08) | about 10–30% | about 94–97% |

---

## 2. Before you record

1. All four services must be running: the backend (`:5000`), the frontend (`:5173`), the ML engine (`:8080`) and Ollama with `llama3.1:8b`.
2. **Reset the students** so that neither has taken the demo quiz yet:
   ```bash
   cd tanya_code/capstone-quiz-portal/backend
   npx ts-node scripts/seed_demo_students.ts
   ```
   This takes about a minute. It deletes and recreates only `student_a` and `student_b`; nothing else in the database changes. Run it again before every new take.
3. **Use two browser profiles**, or one normal window and one private window, so both students can stay logged in side by side. Log in to each at `http://localhost:5173/login`.
4. Set the browser zoom to 110–125% and close other tabs.

> **Why the tutor will be fast:** the tutor caches each explanation by the student's *situation* (ability band, mastery band, weak prerequisites, explanation style), not by who the student is. The rehearsal already generated these exact situations. Uncached, the feedback took **240 s for A** and **29 s for B**. On a second rehearsal with fresh students it came back in **1 s and 0 s**, word for word the same. This only works if you pick **exactly the answers in section 3**: any other wrong option is a new situation and takes minutes, so cut that wait in editing.

---

## 3. The answers to pick

Quiz: **Chapters → Electricity → Ohm's Law and Resistance → "Ohm's Law — Practice Set · Fixed"**

| # | Question (short) | Correct | **Student A picks** | **Student B picks** |
|---|---|---|---|---|
| 1 | Potential difference doubled: what happens to the current? | C | **A** ✗ | **C** ✓ |
| 2 | ★ 12 V across a 4 Ω resistor: what current? | B (3 A) | **D (48 A)** ✗ | **D (48 A)** ✗ |
| 3 | One ohm is equal to… | A | **A** ✓ | **A** ✓ |
| 4 | Wire length doubled: what happens to its resistance? | A | **C** ✗ | **A** ✓ |
| 5 | Bulb draws 0.5 A from 220 V: what is its resistance? | B | **C** ✗ | **B** ✓ |
| 6 | Why is nichrome used in heaters? | D | **D** ✓ | **D** ✓ |

**Result:** A scores 2/6 and B scores 5/6. **Both choose 48 A on Q2**, the classic "multiply V × R" mistake. That's the question you'll compare on camera.

### What the tutor actually says on Q2 (from the rehearsal)

| | Student A | Student B |
|---|---|---|
| Situation the tutor receives | θ ≈ −1.7 (foundational), mastery of this topic 0% (weak), prerequisite *Electric Current and Potential Difference* is a gap | θ ≈ +1.6 (advanced), mastery of this topic 98% (secure), no gaps |
| Opens with | **"Quick refresher"** on electric current and potential difference, the two weak prerequisites | **"The law"**: Ohm's law stated directly, V ∝ I, V = IR |
| Explanation style | **Analogy**: water pressure in a hose, then a numbered step-by-step: I = V/R → 12/4 → 3 A | **Principle first**: short, assumes the basics |
| Length | Long, about 170 words | Short, about 90 words |
| "Check yourself" question | An **easy** one: "According to Ohm's law… V is directly proportional to I" (b = −1.48) | A **hard** "evaluate the claim" question on resistivity (b = +1.75) |
| Level badge on the results page | Beginning | Expert |

Both explanations cite the retrieved NCERT passages with [1], [2] and so on.

> **Be aware:** the model's guess at *why* the student chose 48 A isn't quite right in either explanation. For A it says "multiplied 12 V by itself", and for B "doubled the current"; the real slip is 12 × 4. The corrected working (I = V/R = 3 A) is right in both. If a panelist spots it, say that the LLM's guess about the cause of the error is its weakest part, and that the solution itself is anchored to the teacher's worked answer. To regenerate an explanation, flag its cache entry with `python scripts/tutor_cache.py flag <key>` in `rag-implementation`, but then it's no longer instant.

---

## 4. Shot list

### Shot 1 · Who the students are (about 30 s)
- **Student A → Dashboard.** Point at θ and the weak mastery on *Electric Current and Potential Difference*.
- **Student B → Dashboard.** Point at the high θ and the strong mastery on the same topic.
- *Say:* "Two students with different histories. A never got the basics of current and voltage. B is solid on them."

### Shot 2 · Same quiz (about 45 s)
- **A → Chapters → Electricity → Ohm's Law and Resistance → Ohm's Law — Practice Set · Fixed.** Start it and answer using the table above.
- Speed up or cut most of it in editing, but let **Q2** play at normal speed and show A choosing **48 A**.
- Repeat for **B**. Show B choosing **48 A** on Q2 as well.
- *Say:* "Same six questions in the same order, and both make the same mistake on question 2."

### Shot 3 · Results: ability and mastery update (about 30 s)
- After each submit, the results page shows the **θ banner** (before → after) and the **ability tier**.
- *Say:* "The IRT engine re-estimates ability from every answer, and BKT updates mastery for each concept."

### Shot 4 · ★ The tutor explains Q2 differently (about 60 s, the key shot)
- Scroll each results page to **Q2** and its **"Personalized AI Evaluation"** box. Put the two side by side in editing (split screen).
- Point out:
  - the **level badge** on each box (A gets a beginner-level response, B an expert-level one);
  - **A's explanation** rebuilds the idea from the basics, in simple language, with a refresher on the weak prerequisites (current and potential difference);
  - **B's explanation** is short and principle-first, and treats the mistake as a slip on an easy item;
  - the **"NCERT-Grounded"** note: the explanation is built only from retrieved textbook passages.
- *Say:* "Same question, same wrong answer, and two different explanations. A has a gap in the prerequisites, so the tutor goes back to them. B has the foundations, so the tutor fixes the slip and moves on."

### What each student's learning plan shows after the quiz (verified in a dry run)

| Where | Student A | Student B |
|---|---|---|
| Score | 2 / 6 | 5 / 6 |
| θ banner on the results page | about −1.5 → −1.6 (down) | about 2.1 → 1.85 (down: a mistake on an easy item) |
| **My Modules → Ohm's Law → Open Module → BKT mastery** (top right) | **17%** | **65%** |
| **Learning path** card on that page | "LEARNING PATH — STUDY THESE FIRST. Weakest upstream topic: **Electric Current and Potential Difference (3% mastery)**. 1. Electric Current and Potential Difference 3%; 2. Ohm's Law and Resistance (this topic)" | "LEARNING PATH: **All 1 prerequisite topic is in place.**" |
| **Concepts in this topic → Show → Ohm's Law (E13)** | about 7%, Needs revision | about 53%, Progressing |
| **Overview → Recommended next quiz** | **Electric Current and Potential Difference** (go back to the prerequisite) | **Ohm's Law and Resistance**, adaptive: "at your level (θ = 1.85) you'd expect about 90% correct" |

### Shot 5 · Where to go next (about 30 s)
- **A → Dashboard → "Recommended next quiz".** It sends A back to *Electric Current and Potential Difference* (BKT mastery 3%), the prerequisite, rather than forward.
- **B → Dashboard.** B is pointed forward.
- Optional: **A → Skill Tree** compared with **B → Skill Tree** (A's nodes mostly red/amber, B's green).

### Shot 6 · Optional: the AI Tutor chat
- On both accounts, open **AI Tutor** and type the same question:
  `Why does the current double when I double the voltage?`
- The answers differ in vocabulary and depth. Chat replies are **not cached**, so each takes 30–90 s: cut the wait.

### Shot 7 · Teacher view (about 20 s)
- Log in as **teacher → Analytics** and open each student, or **Knowledge Graph** and pick each student.
- *Say:* "The teacher sees the same diagnosis for the whole class."

---

## 5. What to say if the panel asks

- **"Is this data real?"** The two students are demo accounts. Their history was generated by answering real calibrated questions through the real API. Every θ, mastery value and tutor explanation on screen came from the production engines; nothing was edited by hand.
- **"Why is the explanation different?"** The tutor receives ability (θ), mastery of this topic, the mastery of each prerequisite from the knowledge graph, and earlier attempts. Ability sets the language level, mastery sets the depth, and weak prerequisites add a refresher.
- **"Why do the students' scores differ when they both got Q2 wrong?"** Their other answers differ (2/6 compared with 5/6). Q2 is the one question where both made exactly the same mistake, so it's the fair comparison.
- **"Could the LLM make things up?"** Retrieval is limited to the topic's NCERT passages. For questions in the bank, the teacher's worked solution is given to the model as the authoritative answer.

---

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| No **Practice** or **Practice Set** button | The topic isn't marked learned. Re-run the seed. |
| "Generating personalized evaluation…" for a long time | Ollama is generating. Wait, or check `ollama ps`. The second time the same situation is shown, it comes from the cache. |
| Explanation looks generic ("offline") | Ollama or the ML engine is down. Start them and reload the results page. |
| You took the quiz by mistake | Re-run the seed; it resets both students. |
| Backend restarted mid-seed (ECONNREFUSED) | The backend's file watcher restarted it. Wait 5 s and run the seed again. |
