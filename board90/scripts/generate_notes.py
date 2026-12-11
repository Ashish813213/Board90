"""Generate exam-focused quick notes per chapter from the syllabus + extracted PYQs.

Usage: py -I scripts/generate_notes.py [subject ...] [--force] [--workers 8]
"""
import concurrent.futures as cf
import json
import pathlib
import sys
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ai_common import CONTENT, chat, syllabus  # noqa: E402

SUBJECTS = ["maths", "science", "sst", "english", "french"]

FRENCH = """
FRENCH (CBSE 018, textbook Entre Jeunes X; the student is an Indian Class 10 learner):
- Explain in simple English; every rule is followed by 2-3 short French examples with correct accents; key French terms in **bold**.
- Grammar chapters: concept = the rule step by step (formation, endings, auxiliaries, agreement, word order, trigger words);
  formula = conjugation tables / pronoun tables / transformation tables (markdown tables), including irregular verbs CBSE uses
  (être, avoir, aller, faire, venir, pouvoir, vouloir, devoir, savoir, voir, prendre, mettre, boire, lire, écrire, finir, partir, recevoir);
  diagram = "Answer frameworks": how CBSE sets the question (5 of 7 items, 1 mark each) and a 3-step method to solve each item.
- Culture lessons (L.2 Après le bac, L.3 Chercher du travail, L.4 Le plaisir de lire, L.5 Les médias, L.6 Chacun ses goûts,
  L.7 En pleine forme, L.8 L'environnement, L.10 Vive la République !): concept = the lesson's content and French culture/civilisation
  facts examiners ask (institutions, names, dates, places, numbers, vocabulary of the theme); formula = "Key facts & vocabulary"
  (French word - English meaning table); diagram = "Answer frameworks" for 2-mark short answers and for vrai/faux, associez, complétez.
  Do not include texts marked "Pour aller plus loin" or "Je découvre".
- Reading: strategies for picture/data texts, vrai/faux with justification, "trouvez dans le texte" (synonyms, opposites, word classes).
- Writing: exact CBSE formats with a full model (informal letter ~80 words: lieu, date, salutation, 3 paragraphs, formule finale,
  signature; message in a box; dialogue ordering; text completion) and the official mark split (letter: format 4, ideas 4,
  content/accuracy 2; message: format 2, content 3).
- Tables are welcome. No LaTeX needed.
"""
KINDS = ["concept", "formula", "diagram", "mistakes", "pyq_hotlist", "last_night"]

SCHEMA = {"type": "object", "additionalProperties": False, "properties": {"sections": {"type": "array", "items": {
    "type": "object", "additionalProperties": False,
    "properties": {"kind": {"type": "string", "enum": KINDS}, "title": {"type": "string"}, "body": {"type": "string"}},
    "required": ["kind", "title", "body"]}}}, "required": ["sections"]}

PROMPT = """You write exam-focused QUICK NOTES for a CBSE Class 10 student targeting 90%+ in the 2027 board exam.
Subject: {subject}. Chapter: {chapter} (unit: {unit}, about {weight} marks of the 80-mark paper).
Stick strictly to the rationalised NCERT 2026-27 syllabus content for this chapter.

Past board-paper evidence for this chapter ({n} questions across {years}):
{pyqs}

Write these sections IN THIS ORDER (markdown; maths/chemistry in LaTeX $...$ / $$...$$; concise, scannable bullets; no fluff):
1. kind "concept", title "Key concepts": every definition, law, process and fact examiners reward, with the exact NCERT keywords in **bold**.
2. kind "formula", title "Formulas & facts" (for theory subjects: "Key facts, dates & terms"): a compact list or table.
3. kind "diagram", title "Must-know diagrams": each diagram/map/graph the student must be able to draw or label, with the labels listed
   and how marks are awarded for it. If the chapter has none, give "Answer frameworks" (how to structure 3- and 5-mark answers) instead.
4. kind "mistakes", title "Common mistakes": specific errors that cost marks, each with the fix.
5. kind "pyq_hotlist", title "PYQ hotlist": the most-asked question patterns from the evidence above, ranked, each with years asked and
   a one-line approach. End with 2-3 "likely in 2027" predictions with reasoning.
6. kind "last_night", title "Last-night revision": at most 12 crisp bullets, the absolute essentials.
For English literature chapters: concepts = plot, characters (with traits + evidence), themes, message, literary devices;
formula = key quotes and author/poet facts; diagram = "Answer frameworks" for extract, 40-50 word and 100-120 word answers.
For Reading/Grammar/Writing: rules, formats with marks breakdown, worked micro-examples.
"""


def pyq_lines(subject, chapter_id):
    lines, years = [], Counter()
    for f in sorted((CONTENT / "questions" / subject).glob("*.json"), reverse=True):
        d = json.loads(f.read_text(encoding="utf-8"))
        for q in d["questions"]:
            if q.get("chapterId") == chapter_id:
                years[d["year"]] += q["marks"]
                lines.append(f"- [{d['year']}, {q['marks']}m, {q['type']}] {q['stem'][:260].replace(chr(10), ' ')}")
    return lines, years


def gen(subject, ch, force):
    out = CONTENT / "notes" / subject / f"{ch['id']}.json"
    if out.exists() and not force:
        return f"skip {ch['id']}"
    lines, years = pyq_lines(subject, ch["id"])
    syl = syllabus(subject)
    prompt = PROMPT.format(subject=syl["subject"]["name"], chapter=ch["title"], unit=ch["unit"], weight=ch["weightage"],
                           n=len(lines), years=", ".join(f"{y}: {m}m" for y, m in sorted(years.items(), reverse=True)) or "none found",
                           pyqs="\n".join(lines[:70]) or "(no past questions extracted)")
    if subject == "french":
        prompt += FRENCH
    res = chat([{"role": "user", "content": prompt}], schema=SCHEMA, max_tokens=30000, effort="medium")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"chapterId": ch["id"], "subjectId": subject, "sections": res["sections"],
                               "pyqCount": len(lines)}, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"done {ch['id']} ({len(lines)} pyqs)"


def main():
    args = sys.argv[1:]
    force = "--force" in args
    workers = int(args[args.index("--workers") + 1]) if "--workers" in args else 8
    subjects = [a for a in args if a in SUBJECTS] or SUBJECTS
    jobs = [(s, c) for s in subjects for c in syllabus(s)["chapters"] if c["weightage"] > 0]
    with cf.ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(gen, s, c, force): c["id"] for s, c in jobs}
        for f in cf.as_completed(futs):
            try:
                print(f.result(), flush=True)
            except Exception as e:
                print(f"FAIL {futs[f]}: {e}", flush=True)


if __name__ == "__main__":
    main()
