"""Re-check every extracted question against the rationalised 2026-27 syllabus (chapter + deleted sub-topics).

Usage: py -I scripts/retag_syllabus.py [subject ...]
"""
import concurrent.futures as cf
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ai_common import CONTENT, chat, syllabus  # noqa: E402

DELETED = {
    "maths": "Whole chapter Constructions. Euclid's division lemma/algorithm. Division algorithm for polynomials. "
             "Cross-multiplication method and equations reducible to linear form. Trigonometric ratios of complementary angles. "
             "Area of a triangle in coordinate geometry. Proofs of Pythagoras / converse / area-of-similar-triangles theorems as theorems to prove "
             "(using similarity results in problems is fine). Areas of COMBINATIONS of plane figures (shaded regions made of several shapes) "
             "- but area/perimeter of a circle, sector and segment (60°, 90°, 120°) IS in syllabus. Frustum of a cone; conversion of a solid "
             "from one shape to another (melting/recasting). Cumulative frequency graphs / ogives.",
    "science": "Whole chapters: Periodic Classification of Elements, Sources of Energy, Management of Natural Resources. "
               "Electric motor and electric generator; domestic electric circuits detail beyond basics is fine. "
               "Evolution, speciation, fossils, acquired vs inherited traits from Heredity (Mendel's experiments and sex determination ARE in). "
               "Soaps and detergents are IN; ozone layer and waste management are IN (Our Environment).",
    "sst": "Whole chapters: Novels, Society and History; Work, Life and Leisure; The Nationalist Movement in Indo-China; "
           "Democracy and Diversity; Popular Struggles and Movements; Challenges to Democracy. Consumer Rights is project-only (not theory). "
           "Disaster management is not part of the board paper.",
    "english": "First Flight: The Hundred Dresses I and II, the poem Animals. Footprints: Bholi, The Hack Driver. "
               "Any novel (e.g. The Story of My Life, Diary of a Young Girl as a novel) and older Main Course Book / Literature Reader chapters "
               "from the pre-2018 syllabus (e.g. Two Gentlemen of Verona, Mrs Packletide's Tiger, The Letter, A Shady Plot, Patol Babu, "
               "Virtually True, The Frog and the Nightingale, Not Marble nor the Gilded Monuments, Ozymandias, The Rime of the Ancient Mariner, "
               "Snake, The Dear Departed, Julius Caesar) are NOT in the current syllabus. Reading, grammar and letter/paragraph writing are always IN "
               "(old formats like notice, story, diary entry map to the nearest writing chapter only if they are a letter or analytical paragraph; "
               "otherwise mark off-syllabus).",
}

def schema(ids):
    return {"type": "object", "additionalProperties": False, "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "properties": {"id": {"type": "string"}, "chapterId": {"type": "string", "enum": ids + ["off-syllabus"]}},
        "required": ["id", "chapterId"]}}}, "required": ["items"]}


def run(subject, path):
    d = json.loads(path.read_text(encoding="utf-8"))
    syl = syllabus(subject)
    ids = [c["id"] for c in syl["chapters"] if c["weightage"] > 0]
    chapters = "\n".join(f"  {c['id']}: {c['title']}" for c in syl["chapters"] if c["weightage"] > 0)
    qs = "\n".join(f"[{q['id']}] ({q['marks']}m) {q['stem'][:420].replace(chr(10), ' ')}" for q in d["questions"])
    prompt = (f"Classify each CBSE Class 10 {syl['subject']['name']} question ({d['year']} paper) into the CURRENT 2026-27 syllabus.\n"
              f"Chapters:\n{chapters}\n\nDELETED from the syllabus (classify as off-syllabus if the question NEEDS these):\n{DELETED[subject]}\n\n"
              f"If a question mostly uses in-syllabus content, give its chapter. Return every id.\n\nQuestions:\n{qs}")
    res = chat([{"role": "user", "content": prompt}], schema=schema(ids), max_tokens=20000, effort="low")
    m = {x["id"]: x["chapterId"] for x in res["items"]}
    changed = 0
    for q in d["questions"]:
        if q["id"] not in m:
            continue
        cid = m[q["id"]]
        new_in = cid != "off-syllabus"
        new_ch = cid if new_in else None
        if new_in != q["inSyllabus"] or new_ch != q["chapterId"]:
            changed += 1
        q["inSyllabus"], q["chapterId"] = new_in, new_ch
    path.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"{subject} {d['year']}: {changed} changed, {sum(not q['inSyllabus'] for q in d['questions'])} off-syllabus"


def main():
    subjects = [a for a in sys.argv[1:] if a in DELETED] or list(DELETED)
    jobs = [(s, p) for s in subjects for p in sorted((CONTENT / "questions" / s).glob("*.json"))]
    with cf.ThreadPoolExecutor(8) as ex:
        for f in cf.as_completed([ex.submit(run, s, p) for s, p in jobs]):
            try:
                print(f.result(), flush=True)
            except Exception as e:
                print("FAIL", e, flush=True)


if __name__ == "__main__":
    main()
