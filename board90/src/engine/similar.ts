import type { Question } from '../data/types';

const STOP = new Set(('the and for are was were that this with from have has had what when where which while into than then them they their there these those your you about also find show prove explain write give state ' +
  'using used use given value values question answer marks mark please how why does kya hai hain kaise kyun aur nahi samajh tell can will would should could being been more most less each other such only some any very just like ' +
  'mujhe batao karo krna karna').split(' '));

export function tokens(text: string): string[] {
  return (text.toLowerCase().replace(/\$[^$]*\$/g, ' ').match(/[a-z][a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w));
}

/** Past board questions most similar to a doubt: same chapter first, ranked by shared keywords. */
export function similarQuestions(text: string, pool: Question[], chapterId: string | null, n = 3): Question[] {
  const want = new Set(tokens(text));
  const candidates = pool.filter((q) => q.inSyllabus && (!chapterId || q.chapterId === chapterId));
  const scored = candidates.map((q) => {
    const qt = new Set(tokens(q.stem));
    let score = 0;
    for (const w of want) if (qt.has(w)) score += w.length > 6 ? 2 : 1;
    return { q, score: score + (q.repeatCount ?? 0) * 0.1 + q.marks * 0.01 };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored.filter((s) => s.score >= 1).slice(0, n);
  // With a known chapter but no keyword overlap, still show the most-asked questions from that chapter.
  return (best.length || !chapterId ? best : scored.slice(0, n)).map((s) => s.q);
}
