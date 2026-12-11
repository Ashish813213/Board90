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

FILES = {"maths": "Maths", "science": "Science", "sst": "SST", "english": "English", "french": "French"}
# Official CBSE sample papers / marking schemes downloaded from cbseacademic.nic.in and cbse.gov.in
OFFICIAL_DIR = lambda subject: WORKSPACE / "CBSE_Resources" / f"{FILES[subject]}_official"

FRENCH_RULES = """
FRENCH (CBSE code 018) SPECIFIC RULES — follow them exactly:
- Keep every question, instruction and answer in FRENCH, with correct accents (é è ê à ç ô û ï). No LaTeX needed.
- `type` and `marks` per top-level question (current pattern; older papers may differ, then use the closest type):
  Section A Compréhension = `passage` (usually 10).
  Section B: the informal letter / long composition (choose one) = `la`; the set of short compositions
  (message, mettez le dialogue en ordre, complétez le texte/l'histoire; "any two") = `writing` with the set's total marks.
  Older papers may have separate short-composition questions: each is `writing` with its own marks.
  Section C Grammaire: each grammar question (one topic, e.g. "Conjuguez les verbes", "Trouvez la question",
  "Mettez au discours indirect", pronoms, négation, relatifs, possessifs, démonstratifs, subjonctif) = `grammar`.
  If one printed question number has parts A and B testing two different topics, output it as ONE item
  but tag the chapter of part A, and mention both topics in `topic`.
  Section D Culture et civilisation: short answers on the textbook = `sa`; objective sets
  (vrai ou faux / associez / complétez / choisissez) = `vsa`.
- `chapterId`: Compréhension -> fr-reading; letter -> fr-letter; message/dialogue/texte -> fr-short-writing;
  grammar -> the matching fr-g-* topic (all verb-tense work -> fr-g-verbes);
  culture -> the Entre Jeunes X lesson it comes from (fr-l2 ... fr-l10). Culture questions from lessons NOT in the
  current syllabus (L.1, L.9, L.11 or the old textbook, e.g. Le Tour de France history, la francophonie if not in L2-8/10)
  and grammar topics no longer tested (e.g. adjectifs/pronoms interrogatifs, participe présent, voix passive)
  -> "off-syllabus". General-knowledge culture questions about France that fit a current lesson's theme -> that lesson.
- `modelAnswer` must be COMPLETE and WELL STRUCTURED (markdown), as a topper would write it:
  * Compréhension: answer EVERY sub-part in order, numbered exactly like the paper: (i) (a)… full French sentences
    for short answers; "Vrai"/"Faux" with the supporting phrase from the text; vocabulary items with the exact word.
  * Letter: a full model letter of about 90-110 words in correct informal-letter format:
    place and date (top right, e.g. "New Delhi, le 12 mars 2026"), salutation ("Cher Paul," / "Chère Marie,"),
    3 short paragraphs (opening, content covering every point asked, closing question), formule finale
    ("Amitiés," / "Je t'embrasse," / "Grosses bises,"), name. If the question offers several letter topics,
    write the model letter for the FIRST topic and give 3-4 bullet "Idées pour les autres sujets".
    End with a short "**Mots utiles**" list (5-6 useful expressions).
  * Short compositions: give the model answer for EVERY option (message in a box format with date, heure,
    destinataire, message, signature; the full re-ordered dialogue; the completed text with the filled words in **bold**).
  * Grammar: answer ALL items (also the optional ones), numbered as in the paper, one item per line (blank line between),
    with the answer word(s) in **bold**, the full corrected sentence, and a very short English reason in brackets.
    Use the tense the CBSE marking scheme expects:
    si + imparfait -> conditionnel présent; si + présent -> futur/présent/impératif;
    quand / lorsque / dès que / aussitôt que / après que + an action completed BEFORE a future main verb -> FUTUR ANTÉRIEUR
    (e.g. "Dès que Marie **sera descendue** du train, le guide l'accueillera");
    an action completed before another past action -> plus-que-parfait; il faut que / bien que / pour que / avant que /
    vouloir que / émotion + que -> subjonctif; agree past participles with être and with a preceding COD;
    pronominal verbs take être. Double-check every conjugation (spelling, accents, irregular stems) before writing it.
  * Use blank lines between paragraphs and between the parts of a letter or message (place/date, salutation, body,
    closing, signature) so each appears on its own line in markdown.
  * Culture: answer every item; short answers in 1-2 full French sentences; objective items as "(a) Vrai" etc.
    Add "(L.n)" with the lesson where the fact comes from when you know it.
- `markingPoints` follow the OFFICIAL CBSE French marking scheme (sum = question marks):
  * Letter (10): "Format: lieu, date, salutation, introduction" 2 + "Format: formule finale et signature" 2
    + "Idées et créativité: tous les points du sujet traités" 4 + "Contenu, exactitude, présentation, cohérence" 2.
  * Message (5): "Format: date/heure, destinataire, signature, encadré" 2 + "Contenu: événement/raison, lieu, détails + grammaire" 3.
  * Dialogue / texte à compléter (5): one point per correct blank or line, 1 mark each.
  * For an "any two" short-composition set worth 10, give the message points (5) and the dialogue/text points (5).
  * Grammar "n au choix" sets: n points, each "Item correct (1)" with the expected answer, e.g. "aura fini (1)".
  * Comprehension: one point per sub-part as printed (e.g. "(i)(a) ... 2", "Vrai/Faux x6 0.5 each" as separate points).
  * Culture short answers: 2 per question answered; objective items 1 each.
- `commonMistakes`: real French errors (accents, agreement, auxiliary être/avoir, tense after si/quand, format slips).
- `difficulty`, `competency`: as usual. `figure`: describe any picture/infographic used by the comprehension text.
"""

REF_NOTE = """
OFFICIAL CBSE MARKING SCHEME FOR THIS PAPER (text below). Use its answers and its mark split as the authority:
copy its correct answers, accept its alternatives (/ means "either is correct"), and expand them into the complete,
well-structured model answers required above. Where it says "Réponse libre", write your own model answer to its rubric.
"""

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
                           "statedQuestionCount": {"type": ["integer", "null"]},
                           "statedMaxMarks": {"type": ["number", "null"]},
                           "questions": {"type": "array", "items": q}},
            "required": ["paperTitle", "statedQuestionCount", "statedMaxMarks", "questions"]}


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
- `statedQuestionCount` / `statedMaxMarks`: the number of questions and maximum marks printed on the cover / instructions
  (null if not printed). Your `questions` must cover ALL of them; never stop early.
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


def pdf_text(path, limit=45000):
    return "\n".join(p.get_text() for p in fitz.open(path))[:limit]


def extract(subject, year, force=False):
    """`year` is a board year (2024) or an official sample paper session ("sqp2026_27")."""
    sqp = isinstance(year, str) and year.startswith("sqp")
    OFFICIAL = OFFICIAL_DIR(subject)
    if sqp:
        session = year[3:]                       # "2026_27"
        pdf = OFFICIAL / f"SQP_sample_{session}.pdf"
        ref = OFFICIAL / f"MS_sample_{session}.pdf"
        out = CONTENT / "questions" / subject / f"sqp-{session.replace('_', '-')}.json"
    else:
        pdf = WORKSPACE / "CBSE_PYQs" / f"{FILES[subject]}_PYQs_{year}.pdf"
        ref = OFFICIAL / f"MS_board_{year}.pdf"
        out = CONTENT / "questions" / subject / f"{year}.json"
    if not pdf.exists():
        return f"skip {subject} {year}: no pdf"
    if out.exists() and not force:
        return f"skip {subject} {year}: exists"
    syl = syllabus(subject)
    ids = [c["id"] for c in syl["chapters"]]
    chapters = "\n".join(f"  {c['id']}: {c['title']} ({c['unit']})" for c in syl["chapters"])
    images, texts = render(pdf)
    label = f"Sample Question Paper {session.replace('_', '-')}" if sqp else year
    sys_prompt = PROMPT.format(subject=syl["subject"]["name"], year=label, chapters=chapters)
    if subject == "french":
        sys_prompt += FRENCH_RULES
    content = [{"type": "text", "text": "TEXT LAYER (for reference):\n" + "\n".join(texts)[:60000]}] + images
    has_ref = ref.exists()
    if has_ref:
        content.append({"type": "text", "text": REF_NOTE + "\n" + pdf_text(ref)})
    effort = "high" if subject == "french" else "low"
    msgs = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": content}]
    res = chat(msgs, schema=schema(ids), max_tokens=100000, effort=effort)
    # Self-check against the cover page: every question present and marks add up. Retry with a pointed reminder.
    for _ in range(2):
        n, total = len(res["questions"]), sum(q["marks"] for q in res["questions"])
        want_n, want_m = res.get("statedQuestionCount"), res.get("statedMaxMarks")
        short = (want_n and n < want_n) or (want_m and total < want_m - 0.5)
        if not short:
            break
        print(f"  retry {subject} {year}: got {n} questions / {total} marks, cover says {want_n} / {want_m}", flush=True)
        retry = msgs + [{"role": "user", "content": f"Your previous extraction stopped early: {n} questions and {total} marks, but the paper "
                         f"has {want_n} questions and {want_m} marks. Extract ALL questions from the first to the last page, "
                         f"each with its complete model answer and marking points. Do not stop until question {want_n}."}]
        again = chat(retry, schema=schema(ids), max_tokens=100000, effort=effort)
        if sum(q["marks"] for q in again["questions"]) > total:
            res = again
    qs = []
    for q in res["questions"]:
        insyl = q["chapterId"] != "off-syllabus"
        pts = q["markingPoints"] or [{"text": "Correct answer", "marks": q["marks"]}]
        source = ({"kind": "sqp", "session": session.replace("_", "-"), "number": q["number"], "section": q["section"]} if sqp
                  else {"kind": "pyq", "year": year, "number": q["number"], "section": q["section"]})
        qs.append({
            "id": f"{subject}-{year}-q{q['number']}",
            "subjectId": subject,
            "chapterId": q["chapterId"] if insyl else None,
            "inSyllabus": insyl,
            "topic": q["topic"],
            "source": source,
            "type": q["type"], "marks": q["marks"], "difficulty": q["difficulty"],
            "competency": q["competency"], "stem": q["stem"],
            "options": q["options"] or None, "correctOption": q["correctOption"],
            "figure": q["figure"], "modelAnswer": q["modelAnswer"],
            "markingScheme": {"points": pts}, "commonMistakes": q["commonMistakes"],
            "alternative": q["alternative"],
        })
    out.parent.mkdir(parents=True, exist_ok=True)
    meta = {"subjectId": subject, "year": year, "title": res["paperTitle"],
            "statedQuestionCount": res.get("statedQuestionCount"), "statedMaxMarks": res.get("statedMaxMarks")}
    if sqp:
        s = session.replace("_", "-")
        meta.update({"year": int(s[:4]) + 1, "kind": "sqp", "session": s, "title": f"CBSE Sample Paper {s} (official answers)"})
    if has_ref:
        meta["officialScheme"] = ref.name
    meta["questions"] = qs
    out.write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    return f"done {subject} {year}: {len(qs)} questions, {sum(q['marks'] for q in qs)} marks{' (official MS)' if has_ref else ''}"


def main():
    args = sys.argv[1:]
    force = "--force" in args
    years = [2024, 2023, 2022, 2020, 2019, 2018, 2017, 2016, 2015, 2014]
    workers = 4
    if "--years" in args:
        years = [y if y.startswith("sqp") else int(y) for y in args[args.index("--years") + 1].split(",")]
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
