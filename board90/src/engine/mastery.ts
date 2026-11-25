import type { Mastery, Response } from '../data/types';

export const DAY = 86_400_000;
export const HALF_LIFE_DAYS = 14;
export const LEITNER_DAYS = [1, 2, 4, 7, 14];

/** Recency-weighted, marks-weighted accuracy per chapter (0..1). */
export function chapterScores(responses: Response[], now = Date.now()) {
  const acc = new Map<string, { num: number; den: number; n: number; last: number; subjectId: string }>();
  for (const r of responses) {
    if (!r.chapterId || r.marksAwarded === null || r.marksAwarded === undefined || r.marks <= 0) continue;
    const age = Math.max(0, (now - r.at) / DAY);
    const w = Math.pow(0.5, age / HALF_LIFE_DAYS) * r.marks;
    const a = acc.get(r.chapterId) ?? { num: 0, den: 0, n: 0, last: 0, subjectId: r.subjectId };
    a.num += w * (r.marksAwarded / r.marks);
    a.den += w;
    a.n += 1;
    a.last = Math.max(a.last, r.at);
    acc.set(r.chapterId, a);
  }
  return acc;
}

/** Leitner box update after a session where the chapter accuracy was `acc`. */
export function nextBox(box: number, acc: number) {
  if (acc >= 0.8) return Math.min(5, box + 1);
  if (acc < 0.5) return 1;
  return Math.max(1, box);
}

/** Recompute mastery rows from all responses, then apply Leitner updates for the chapters in `session`. */
export function updateMastery(prev: Map<string, Mastery>, all: Response[], session: Response[], now = Date.now()): Mastery[] {
  const scores = chapterScores(all, now);
  const sessionAcc = new Map<string, { a: number; m: number }>();
  for (const r of session) {
    if (!r.chapterId || r.marksAwarded == null) continue;
    const s = sessionAcc.get(r.chapterId) ?? { a: 0, m: 0 };
    s.a += r.marksAwarded; s.m += r.marks;
    sessionAcc.set(r.chapterId, s);
  }
  const out: Mastery[] = [];
  for (const [chapterId, s] of scores) {
    const p = prev.get(chapterId);
    let box = p?.box ?? 1;
    let nextReview = p?.nextReview ?? now + DAY;
    const sa = sessionAcc.get(chapterId);
    if (sa && sa.m > 0) {
      box = nextBox(box, sa.a / sa.m);
      nextReview = now + LEITNER_DAYS[box - 1] * DAY;
    }
    out.push({ chapterId, subjectId: s.subjectId, score: s.den ? s.num / s.den : 0, attempts: s.n, lastSeen: s.last, box, nextReview });
  }
  return out;
}

export const masteryBand = (score: number | undefined) =>
  score === undefined ? 'unknown' : score >= 0.8 ? 'strong' : score >= 0.6 ? 'ok' : 'weak';
