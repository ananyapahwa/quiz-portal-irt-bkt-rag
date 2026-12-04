"""Export the concept knowledge graph + calibrated items for the frontend
Knowledge Graph Simulation page (frontend/src/pages/Simulation.tsx).

Reads prisma/dev.db read-only and writes frontend/src/data/simGraph.json.

    python3 backend/scripts/export_sim_graph.py [path/to/dev.db] [out.json]
"""
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]  # capstone-quiz-portal/
db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "backend/prisma/dev.db"
out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "frontend/src/data/simGraph.json"

con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

concepts = [
    {"code": r["code"], "name": r["name"], "topic": r["topic"], "chapter": r["chapter"]}
    for r in con.execute(
        """select c.code, c.name, t.name as topic, ch.name as chapter
           from Concept c join Topic t on t.id = c.topicId join Chapter ch on ch.id = t.chapterId
           order by c.code"""
    )
]

edges = [
    {"from": r["p"], "to": r["c"]}
    for r in con.execute(
        """select p.code as p, c.code as c from ConceptPrerequisite cp
           join Concept c on c.id = cp.conceptId join Concept p on p.id = cp.prerequisiteId
           order by p.code, c.code"""
    )
]

# One entry per bank question (the same bank item is copied into several quizzes).
items: dict = {}
seen = set()
for r in con.execute(
    """select q.id, q.bankQuestionId, q.text, q.irtA as a, q.irtB as b, q.irtC as c, co.code
       from QuestionConcept qc join Question q on q.id = qc.questionId
       join Concept co on co.id = qc.conceptId
       where qc.isPrimary = 1 and q.irtA is not null and q.irtB is not null
       order by co.code, q.irtB"""
):
    key = r["bankQuestionId"] or r["id"]
    if key in seen:
        continue
    seen.add(key)
    items.setdefault(r["code"], []).append({
        "id": key,
        "text": r["text"],
        "a": round(r["a"], 4),
        "b": round(r["b"], 4),
        "c": round(r["c"], 4) if r["c"] is not None else 0.0,
    })

out_path.parent.mkdir(parents=True, exist_ok=True)
out_path.write_text(json.dumps({"concepts": concepts, "edges": edges, "items": items}, indent=1, ensure_ascii=False))
print(f"{len(concepts)} concepts, {len(edges)} edges, {sum(map(len, items.values()))} items -> {out_path}")
