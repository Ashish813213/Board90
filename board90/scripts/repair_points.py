"""Rebuild marking points for questions whose points do not add up to the question's marks (main or OR alternative).

AI marking awards marks from these points, so a 12-mark question whose points total 3 could never score above 3.
Usage: py -I scripts/repair_points.py [subject ...]
"""
import concurrent.futures as cf
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ai_common import CONTENT, chat  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
POINT = {"type": "object", "additionalProperties": False,
         "properties": {"text": {"type": "string"}, "marks": {"type": "number"}}, "required": ["text", "marks"]}
SCHEMA = {"type": "object", "additionalProperties": False,
          "properties": {"points": {"type": "array", "items": POINT}}, "required": ["points"]}


def fix(q, stem, answer, points):
    prompt = f"""CBSE Class 10 question worth {q['marks']} marks. Its marking points add up to {sum(p['marks'] for p in points)}, which is wrong.
Write CBSE marking-scheme value points that add up to EXACTLY {q['marks']} marks.
- "Answer any n of m" sets: one point per item the student must answer (n points), each "Any one correct item: ..." with the item's marks,
  listing the expected answers of all items across the points.
- A question with an internal choice: points for ONE alternative only.
- Keep the wording and language of the existing points/answer (French stays French). Use half marks only where CBSE does.

QUESTION: {stem[:3000]}
MODEL ANSWER: {answer[:4000]}
CURRENT POINTS: {json.dumps(points, ensure_ascii=False)}"""
    out = chat([{"role": "user", "content": prompt}], schema=SCHEMA, max_tokens=12000, effort="medium")["points"]
    return out if abs(sum(p["marks"] for p in out) - q["marks"]) < 0.01 else None


def process(path):
    d = json.loads(path.read_text(encoding="utf-8"))
    log = []
    for q in d["questions"]:
        pts = q["markingScheme"]["points"]
        if abs(sum(p["marks"] for p in pts) - q["marks"]) > 0.01:
            new = fix(q, q["stem"], q["modelAnswer"], pts)
            if new:
                q["markingScheme"]["points"] = new
                log.append(f"Q{q['source'].get('number')} fixed")
            else:
                log.append(f"Q{q['source'].get('number')} FAILED")
        alt = q.get("alternative")
        if alt and alt.get("markingPoints") and abs(sum(p["marks"] for p in alt["markingPoints"]) - q["marks"]) > 0.01:
            new = fix(q, alt["stem"], alt["modelAnswer"], alt["markingPoints"])
            if new:
                alt["markingPoints"] = new
                log.append(f"Q{q['source'].get('number')} (OR) fixed")
    if log:
        path.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"{path.parent.name}/{path.name}: {', '.join(log)}" if log else None


def main():
    subjects = sys.argv[1:] or [p.name for p in (CONTENT / "questions").iterdir() if p.is_dir()]
    files = [f for s in subjects for f in sorted((CONTENT / "questions" / s).glob("*.json"))]
    with cf.ThreadPoolExecutor(8) as ex:
        for r in ex.map(process, files):
            if r:
                print(r, flush=True)


if __name__ == "__main__":
    main()
