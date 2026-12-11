"""Tidy extracted French papers so they work as per-topic practice:

1. Split multi-topic grammar questions (e.g. 2024 Q4 = 30 marks, parts A-F) into one 5-mark item per topic.
2. Fix an internal choice ("OU") whose two alternatives were added together when the paper total exceeds the cover.
3. Tag culture questions left without a lesson.

Usage: py -I scripts/french_postprocess.py [file-stem ...]   (default: every content/questions/french/*.json)
"""
import concurrent.futures as cf
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ai_common import CONTENT, chat, syllabus  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
SYL = syllabus("french")
IDS = [c["id"] for c in SYL["chapters"]]
GRAMMAR_IDS = [c["id"] for c in SYL["chapters"] if c["id"].startswith("fr-g-")]
LESSON_IDS = [c["id"] for c in SYL["chapters"] if c["id"].startswith("fr-l")]
CHAPTERS = "\n".join(f"  {c['id']}: {c['title']}" for c in SYL["chapters"])

POINT = {"type": "object", "additionalProperties": False,
         "properties": {"text": {"type": "string"}, "marks": {"type": "number"}}, "required": ["text", "marks"]}
ALT = {"type": ["object", "null"], "additionalProperties": False,
       "properties": {"stem": {"type": "string"}, "options": {"type": "array", "items": {"type": "string"}},
                      "correctOption": {"type": ["integer", "null"]}, "modelAnswer": {"type": "string"},
                      "markingPoints": {"type": "array", "items": POINT}},
       "required": ["stem", "options", "correctOption", "modelAnswer", "markingPoints"]}

SPLIT_SCHEMA = {"type": "object", "additionalProperties": False, "properties": {"parts": {"type": "array", "items": {
    "type": "object", "additionalProperties": False,
    "properties": {"part": {"type": "string"}, "topic": {"type": "string"}, "chapterId": {"type": "string", "enum": GRAMMAR_IDS},
                   "marks": {"type": "number"}, "stem": {"type": "string"}, "modelAnswer": {"type": "string"},
                   "markingPoints": {"type": "array", "items": POINT}, "commonMistakes": {"type": "array", "items": {"type": "string"}},
                   "alternative": ALT},
    "required": ["part", "topic", "chapterId", "marks", "stem", "modelAnswer", "markingPoints", "commonMistakes", "alternative"]}}},
    "required": ["parts"]}

CHOICE_SCHEMA = {"type": "object", "additionalProperties": False, "properties": {
    "marks": {"type": "number"}, "stem": {"type": "string"}, "modelAnswer": {"type": "string"},
    "markingPoints": {"type": "array", "items": POINT}, "alternative": ALT},
    "required": ["marks", "stem", "modelAnswer", "markingPoints", "alternative"]}

TAG_SCHEMA = {"type": "object", "additionalProperties": False,
              "properties": {"chapterId": {"type": "string", "enum": LESSON_IDS + ["off-syllabus"]}}, "required": ["chapterId"]}


def split_grammar(q):
    prompt = f"""This CBSE Class 10 French grammar question (total {q['marks']} marks) contains several lettered parts, each testing one
grammar topic. Split it into one item PER PART (A, B, C ... or (a), (b) ... as printed). Keep each part's French instructions and items
exactly, its marks as printed (usually 5), its complete model answer (every item, answer in **bold**, full sentence, short English reason,
blank line between items), and its marking points (one per item to be answered, 1 mark each, summing to the part's marks).
If a part has an internal choice "(I) ... OU (II) ...", keep (I) as the part and put (II) in `alternative`.
chapterId must be the grammar topic of that part:
{CHAPTERS}

QUESTION JSON:
{json.dumps({k: q[k] for k in ('stem', 'modelAnswer', 'markingScheme', 'commonMistakes', 'alternative')}, ensure_ascii=False)}"""
    return chat([{"role": "user", "content": prompt}], schema=SPLIT_SCHEMA, max_tokens=40000, effort="medium")["parts"]


def fix_choice(q, should_be):
    prompt = f"""This CBSE Class 10 French question was recorded as {q['marks']} marks, but it is an internal choice
("(a) ... OU (b) ...") worth {should_be} marks in total: the student answers only one alternative.
Return the corrected item: marks = {should_be}; `stem` = alternative (a) only; `alternative` = alternative (b) with its own complete
model answer and marking points (summing to {should_be}); `modelAnswer` and `markingPoints` for (a) only (summing to {should_be}).
Keep all French text and answers exactly.

QUESTION JSON:
{json.dumps({k: q[k] for k in ('stem', 'modelAnswer', 'markingScheme', 'alternative')}, ensure_ascii=False)}"""
    return chat([{"role": "user", "content": prompt}], schema=CHOICE_SCHEMA, max_tokens=30000, effort="medium")


def tag_lesson(q):
    prompt = f"""Which lesson of the CURRENT CBSE Class 10 French syllabus (Entre Jeunes X) does this culture question belong to?
If its items mix lessons, pick the lesson most of its items come from. Answer "off-syllabus" only if the content is clearly
not in lessons 2-8 or 10 (e.g. an older textbook, L.1, L.9, L.11).
Lessons:
{CHAPTERS}

QUESTION: {q['stem'][:2500]}"""
    return chat([{"role": "user", "content": prompt}], schema=TAG_SCHEMA, max_tokens=4000, effort="low")["chapterId"]


def process(path):
    d = json.loads(path.read_text(encoding="utf-8"))
    log, out = [], []
    stated = d.get("statedMaxMarks")
    total = sum(q["marks"] for q in d["questions"])
    for q in d["questions"]:
        n = q["source"].get("number")
        # 1. multi-topic grammar question -> parts
        if q["type"] == "grammar" and q["marks"] > 5 and q["inSyllabus"] and d["year"] >= 2018:
            parts = split_grammar(q)
            if parts and abs(sum(p["marks"] for p in parts) - q["marks"]) < 0.01:
                for i, p in enumerate(parts):
                    raw = p["part"].strip("().: ").upper()
                    letter = raw if len(raw) == 1 and raw.isalpha() else chr(65 + i)
                    out.append({**q, "id": f"{q['id']}{letter.lower()}", "chapterId": p["chapterId"], "inSyllabus": True,
                                "topic": p["topic"], "marks": p["marks"], "stem": f"**({letter})** " + p["stem"],
                                "modelAnswer": p["modelAnswer"], "markingScheme": {"points": p["markingPoints"]},
                                "commonMistakes": p["commonMistakes"], "alternative": p["alternative"],
                                "source": {**q["source"], "part": letter}})
                log.append(f"Q{n} split into {len(parts)} parts")
                continue
            log.append(f"Q{n} split FAILED (marks did not add up), kept as is")
        # 2. an OU question counted twice
        # (letters, short writing and comprehension legitimately offer a choice of topics: never touch them)
        if (stated and total > stated and q["alternative"] is None and q["type"] in ("sa", "vsa", "grammar")
                and ("OU" in q["stem"] or "Or)" in q["stem"])):
            should = q["marks"] - (total - stated)
            if should > 0 and should in (2, 5, 10):
                fixed = fix_choice(q, should)
                if abs(sum(p["marks"] for p in fixed["markingPoints"]) - should) < 0.01:
                    total -= q["marks"] - should
                    q = {**q, "marks": should, "stem": fixed["stem"], "modelAnswer": fixed["modelAnswer"],
                         "markingScheme": {"points": fixed["markingPoints"]}, "alternative": fixed["alternative"]}
                    log.append(f"Q{n} internal choice fixed -> {should} marks")
        # 3. culture question without a lesson
        if q["type"] in ("sa", "vsa") and not q["chapterId"] and "D" in str(q["source"].get("section", "")).upper():
            ch = tag_lesson(q)
            if ch != "off-syllabus":
                q = {**q, "chapterId": ch, "inSyllabus": True}
                log.append(f"Q{n} tagged {ch}")
        out.append(q)
    if log:
        d["questions"] = out
        path.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"{path.name}: {'; '.join(log) or 'no change'}"


def main():
    stems = sys.argv[1:]
    files = sorted((CONTENT / "questions" / "french").glob("*.json"))
    if stems:
        files = [f for f in files if f.stem in stems]
    with cf.ThreadPoolExecutor(6) as ex:
        for r in ex.map(process, files):
            print(r, flush=True)


if __name__ == "__main__":
    main()
