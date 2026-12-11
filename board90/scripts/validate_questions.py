"""Sanity-check extracted papers: counts, marks, marking-point sums, empty answers, chapter tags.

Usage: py -I scripts/validate_questions.py [subject ...]
Exit code 1 if any paper looks incomplete.
"""
import json
import pathlib
import sys

sys.stdout.reconfigure(encoding="utf-8")
CONTENT = pathlib.Path(__file__).resolve().parent.parent / "content"


def main():
    subjects = sys.argv[1:] or [p.name for p in (CONTENT / "questions").iterdir() if p.is_dir()]
    bad = 0
    for s in subjects:
        syl = json.loads((CONTENT / "syllabus" / f"{s}.json").read_text(encoding="utf-8"))
        ids = {c["id"] for c in syl["chapters"]}
        seen = set()
        print(f"== {s}")
        for f in sorted((CONTENT / "questions" / s).glob("*.json")):
            d = json.loads(f.read_text(encoding="utf-8"))
            qs = d["questions"]
            total = sum(q["marks"] for q in qs)
            issues = []
            for q in qs:
                pts = sum(p["marks"] for p in q["markingScheme"]["points"])
                if abs(pts - q["marks"]) > 0.01:
                    issues.append(f"Q{q['source'].get('number')} points {pts} != {q['marks']}")
                alt = q.get("alternative") or {}
                if alt.get("markingPoints") and abs(sum(p["marks"] for p in alt["markingPoints"]) - q["marks"]) > 0.01:
                    issues.append(f"Q{q['source'].get('number')} OR points mismatch")
                if len((q.get("modelAnswer") or "").strip()) < 20 and q["type"] not in ("mcq", "assertion_reason") and q["marks"] > 1 and q["inSyllabus"]:
                    issues.append(f"Q{q['source'].get('number')} short answer")
                if q["chapterId"] and q["chapterId"] not in ids:
                    issues.append(f"Q{q['source'].get('number')} unknown chapter {q['chapterId']}")
                if q["chapterId"]:
                    seen.add(q["chapterId"])
            dup = len(qs) - len({q["id"] for q in qs})
            if dup:
                issues.append(f"{dup} duplicate ids")
            off = sum(1 for q in qs if not q["inSyllabus"])
            nums = sorted(q["source"].get("number") or 0 for q in qs)
            gaps = [n for n in range(1, (nums[-1] if nums else 0) + 1) if n not in nums]
            if gaps:
                issues.append(f"missing numbers {gaps}")
            want_n, want_m = d.get("statedQuestionCount"), d.get("statedMaxMarks")
            if want_n and len(qs) < want_n:
                issues.append(f"cover says {want_n} questions")
            if want_m and total < want_m - 0.5:
                issues.append(f"cover says {want_m} marks")
            if s == "french" and d.get("kind") != "sqp" and "statedMaxMarks" not in d and (len(qs) < 10 and d["year"] != 2022):
                issues.append("old extraction, re-check question count")
            flag = "OK " if not issues and total >= 40 else "BAD"
            if flag == "BAD":
                bad += 1
            tag = d.get("kind", "board") + (" +officialMS" if d.get("officialScheme") else "")
            print(f"  {flag} {f.name:22} {len(qs):3} q {total:5} marks  off-syllabus {off:2}  [{tag}]  {'; '.join(issues[:4])}")
        missing = sorted(ids - seen)
        print(f"  chapters never tagged: {missing or 'none'}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
