"""Write a complete model answer + marking points for in-syllabus questions that have none
(e.g. the solved PDF said "Out of syllabus" under an older syllabus, but the question is examinable in 2026-27).

Usage: py -I scripts/fill_answers.py [subject ...]
"""
import concurrent.futures as cf
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ai_common import CONTENT, chat, syllabus  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
POINT = {"type": "object", "additionalProperties": False,
         "properties": {"text": {"type": "string"}, "marks": {"type": "number"}}, "required": ["text", "marks"]}
SCHEMA = {"type": "object", "additionalProperties": False, "properties": {
    "modelAnswer": {"type": "string"}, "markingPoints": {"type": "array", "items": POINT},
    "commonMistakes": {"type": "array", "items": {"type": "string"}}},
    "required": ["modelAnswer", "markingPoints", "commonMistakes"]}


def missing(q):
    a = (q.get("modelAnswer") or "").strip()
    return q["inSyllabus"] and q["type"] not in ("mcq", "assertion_reason") and q["marks"] > 1 and (len(a) < 20 or "syllabus" in a.lower()[:40])


def process(path, subject):
    d = json.loads(path.read_text(encoding="utf-8"))
    name = syllabus(subject)["subject"]["name"]
    log = []
    for q in d["questions"]:
        if not missing(q):
            continue
        prompt = f"""Write the complete model answer for this CBSE Class 10 {name} board question ({d['year']}, {q['marks']} marks),
exactly as a topper would write it in the 2027 board exam under the current 2026-27 NCERT syllabus (markdown; maths/chemistry in
LaTeX $...$; value points with NCERT keywords in bold; diagrams described with labels). Then CBSE marking-scheme value points that
add up to exactly {q['marks']} marks, and 1-3 common mistakes.

QUESTION: {q['stem'][:4000]}
{('FIGURE: ' + q['figure']) if q.get('figure') else ''}"""
        out = chat([{"role": "user", "content": prompt}], schema=SCHEMA, max_tokens=16000, effort="medium")
        if abs(sum(p["marks"] for p in out["markingPoints"]) - q["marks"]) < 0.01:
            q["modelAnswer"], q["markingScheme"], q["commonMistakes"] = out["modelAnswer"], {"points": out["markingPoints"]}, out["commonMistakes"]
            log.append(f"Q{q['source'].get('number')} answered")
        else:
            log.append(f"Q{q['source'].get('number')} FAILED")
    if log:
        path.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
        return f"{subject}/{path.name}: {', '.join(log)}"
    return None


def main():
    subjects = sys.argv[1:] or [p.name for p in (CONTENT / "questions").iterdir() if p.is_dir()]
    jobs = [(f, s) for s in subjects for f in sorted((CONTENT / "questions" / s).glob("*.json"))]
    with cf.ThreadPoolExecutor(8) as ex:
        for r in ex.map(lambda j: process(*j), jobs):
            if r:
                print(r, flush=True)


if __name__ == "__main__":
    main()
