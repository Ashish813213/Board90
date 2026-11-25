"""Extract questions + step-wise marking schemes from solved CBSE papers into content/questions.

Usage:  py -I scripts/extract_papers.py [subject ...] [--years 2024,2023] [--workers 4] [--force]
Reads PDFs from ../CBSE_PYQs/<Subject>_PYQs_<year>.pdf
"""
import base64
import concurrent.futures as cf
import json
import re
import sys
import traceback

import pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fitz  # PyMuPDF

from ai_common import CACHE, CONTENT, WORKSPACE, chat, syllabus

FILES = {"maths": "Maths", "science": "Science", "sst": "SST", "english": "English"}

TYPES = ["mcq", "assertion_reason", "vsa", "sa", "la", "case", "map",
         "passage", "grammar", "writing", "extract"]


def schema(chapter_ids):
    point = {"type": "object", "additionalProperties": False,
             "properties": {"text": {"type": "string"}, "marks": {"type": "number"}},
             "required": ["text", "marks"]}
    alt = {"type": ["object", "null"], "additionalProperties": False,
           "properties": {"stem": {"type": "string"},
                          "options": {"type": "array", "items": {"type": "string"}},
                          "correctOption": {"type": ["integer", "null"]},
                          "modelAnswer": {"type": "string"},
                          "markingPoints": {"type": "array", "items": point}},
           "required": ["stem", "options", "correctOption", "modelAnswer", "markingPoints"]}
    q = {"type": "object", "additionalProperties": False, "properties": {
        "number": {"type": "integer"},
        "section": {"type": "string"},
        "type": {"type": "string", "enum": TYPES},
        "marks": {"type": "number"},
        "chapterId": {"type": "string", "enum": chapter_ids + ["off-syllabus"]},
        "topic": {"type": "string"},
        "difficulty": {"type": "integer", "enum": [1, 2, 3]},
        "competency": {"type": "boolean"},
        "stem": {"type": "string"},
        "options": {"type": "array", "items": {"type": "string"}},
        "correctOption": {"type": ["integer", "null"]},
        "figure": {"type": ["string", "null"]},
        "modelAnswer": {"type": "string"},
        "markingPoints": {"type": "array", "items": point},
        "commonMistakes": {"type": "array", "items": {"type": "string"}},
        "alternative": alt},
        "required": ["number", "section", "type", "marks", "chapterId", "topic", "difficulty",
                     "competency", "stem", "options", "correctOption", "figure", "modelAnswer",
                     "markingPoints", "commonMistakes", "alternative"]}
    return {"type": "object", "additionalProperties": False,
            "properties": {"paperTitle": {"type": "string"},
                           "questions": {"type": "array", "items": q}},
            "required": ["paperTitle", "questions"]}


PROMPT = """You are digitising a solved CBSE Class 10 {subject} board paper ({year}) for a study app.
The page images are authoritative; the text layer is provided only to help (its maths symbols are broken).

Extract EVERY numbered question in order, with its solution, as JSON. Rules:
- One item per top-level question number. Case studies / passages / grammar sets / extracts: keep sub-parts inside
  `stem` as a markdown list "(i) ...", and give the TOTAL marks of the question.
- Write all mathematics in LaTeX between $...$ (inline) or $$...$$ (display). Chemical formulas like $H_2SO_4$.
- `type`: mcq | assertion_reason | vsa (2 marks) | sa (3 marks) | la (4-6 marks long answer) | case (case/source based)
  | map | passage (reading comprehension) | grammar | writing (letter/paragraph) | extract (literature extract).
  For English, "answer any four of five" type sets are `sa` with the full set's marks.
- MCQ / assertion-reason: put options in `options` WITHOUT the (a)/(b) prefix, `correctOption` = 0-based index.
  Other types: options = [], correctOption = null.
- If the question has an internal choice ("OR"), put the second alternative in `alternative`; else null.
- `figure`: if the question depends on a figure/map/graph, describe it precisely in words (labels, values, angles); else null.
- `modelAnswer`: the full solution in markdown, as a topper would write it in the exam (steps, units, diagrams described).
- `markingPoints`: split the answer into CBSE marking-scheme style value points; marks must sum to the question's marks.
  For MCQs: a single point worth 1.
- `chapterId`: pick from this current-syllabus list (use "off-syllabus" ONLY for chapters deleted from the 2026-27 syllabus,
  e.g. Constructions, Sources of Energy, Management of Natural Resources, Periodic Classification, Hundred Dresses, Bholi, The Hack Driver, Animals, Novels):
{chapters}
- `difficulty`: 1 easy, 2 medium, 3 hard. `competency`: true for application / case / real-life / analysis based questions.
- `commonMistakes`: 1-3 specific mistakes students make on this question (empty list for trivial MCQs).
- Skip publisher adverts, answer keys duplicated elsewhere, and page furniture.
"""


def render(pdf):
    doc = fitz.open(pdf)
    parts, texts = [], []
    for i, page in enumerate(doc):
        png = page.get_pixmap(dpi=100).tobytes("png")
        parts.append({"type": "image_url", "image_url": {
            "url": "data:image/png;base64," + base64.b64encode(png).decode(), "detail": "high"}})
        texts.append(f"--- page {i + 1} ---\n" + page.get_text()[:6000])
    return parts, texts


def extract(subject, year, force=False):
    pdf = WORKSPACE / "CBSE_PYQs" / f"{FILES[subject]}_PYQs_{year}.pdf"
    out = CONTENT / "questions" / subject / f"{year}.json"
    if not pdf.exists():
        return f"skip {subject} {year}: no pdf"
    if out.exists() and not force:
        return f"skip {subject} {year}: exists"
    syl = syllabus(subject)
    ids = [c["id"] for c in syl["chapters"]]
    chapters = "\n".join(f"  {c['id']}: {c['title']} ({c['unit']})" for c in syl["chapters"])
    images, texts = render(pdf)
    sys_prompt = PROMPT.format(subject=syl["subject"]["name"], year=year, chapters=chapters)
    content = [{"type": "text", "text": "TEXT LAYER (for reference):\n" + "\n".join(texts)[:60000]}] + images
    res = chat([{"role": "system", "content": sys_prompt}, {"role": "user", "content": content}],
               schema=schema(ids), max_tokens=100000)
    qs = []
    for q in res["questions"]:
        insyl = q["chapterId"] != "off-syllabus"
        pts = q["markingPoints"] or [{"text": "Correct answer", "marks": q["marks"]}]
        qs.append({
            "id": f"{subject}-{year}-q{q['number']}",
            "subjectId": subject,
            "chapterId": q["chapterId"] if insyl else None,
            "inSyllabus": insyl,
            "topic": q["topic"],
            "source": {"kind": "pyq", "year": year, "number": q["number"], "section": q["section"]},
            "type": q["type"], "marks": q["marks"], "difficulty": q["difficulty"],
            "competency": q["competency"], "stem": q["stem"],
            "options": q["options"] or None, "correctOption": q["correctOption"],
            "figure": q["figure"], "modelAnswer": q["modelAnswer"],
            "markingScheme": {"points": pts}, "commonMistakes": q["commonMistakes"],
            "alternative": q["alternative"],
        })
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"subjectId": subject, "year": year, "title": res["paperTitle"],
                               "questions": qs}, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"done {subject} {year}: {len(qs)} questions, {sum(q['marks'] for q in qs)} marks"


def main():
    args = sys.argv[1:]
    force = "--force" in args
    years = [2024, 2023, 2022, 2020, 2019, 2018, 2017, 2016, 2015, 2014]
    workers = 4
    if "--years" in args:
        years = [int(y) for y in args[args.index("--years") + 1].split(",")]
    if "--workers" in args:
        workers = int(args[args.index("--workers") + 1])
    subjects = [a for a in args if a in FILES] or list(FILES)
    jobs = [(s, y) for y in years for s in subjects]
    CACHE.mkdir(parents=True, exist_ok=True)
    with cf.ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(extract, s, y, force): (s, y) for s, y in jobs}
        for f in cf.as_completed(futs):
            s, y = futs[f]
            try:
                print(f.result(), flush=True)
            except Exception as e:  # keep going on failures
                print(f"FAIL {s} {y}: {e}", flush=True)
                (CACHE / f"fail-{s}-{y}.txt").write_text(traceback.format_exc())


if __name__ == "__main__":
    main()
