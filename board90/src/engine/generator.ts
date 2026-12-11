import type { Blueprint, Chapter, Paper, PaperKind, Question, Subject } from '../data/types';

/** Small seeded PRNG (mulberry32) so a paper can be regenerated exactly. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GenInput {
  subject: Subject; blueprint: Blueprint; chapters: Chapter[]; pool: Question[];
  mastery: Map<string, number>; exclude?: Set<string>; seed?: number; kind?: PaperKind; currentYear?: number;
  weights?: { freq: number; gap: number; unit: number; weak: number };
}
export interface GenResult { paper: Paper; missing: { section: string; marks: number; types: string[] }[]; totalMarks: number }

/** Chapter-level statistics from past papers: how often and how recently a chapter is examined. */
export function chapterStats(pool: Question[]) {
  const years = new Set<number>();
  const stats = new Map<string, { marks: number; years: Set<number>; last: number }>();
  for (const q of pool) {
    if (!q.chapterId || !q.source.year) continue;
    years.add(q.source.year);
    const s = stats.get(q.chapterId) ?? { marks: 0, years: new Set<number>(), last: 0 };
    s.marks += q.marks; s.years.add(q.source.year); s.last = Math.max(s.last, q.source.year);
    stats.set(q.chapterId, s);
  }
  return { stats, paperCount: years.size || 1 };
}

export function generatePaper(inp: GenInput): GenResult {
  const { subject, blueprint, chapters, mastery, exclude = new Set(), kind = 'predicted' } = inp;
  const seed = inp.seed ?? Date.now() % 1_000_000;
  const rand = rng(seed);
  const w = inp.weights ?? { freq: 0.3, gap: 0.2, unit: 0.25, weak: 0.25 };
  const currentYear = inp.currentYear ?? new Date().getFullYear();
  const chById = new Map(chapters.map((c) => [c.id, c]));
  const pool = inp.pool.filter((q) => q.subjectId === subject.id && q.inSyllabus && q.chapterId && chById.has(q.chapterId));
  const { stats, paperCount } = chapterStats(pool);
  const maxFreq = Math.max(1, ...[...stats.values()].map((s) => s.marks / paperCount));
  const maxW = Math.max(1, ...chapters.map((c) => c.weightage));

  const unitTarget = new Map(subject.units.map((u) => [u.name, u.marks]));
  const unitUsed = new Map<string, number>();
  const diffCount = { 1: 0, 2: 0, 3: 0 } as Record<number, number>;
  const diffTarget = { 1: 0.3, 2: 0.5, 3: 0.2 } as Record<number, number>;
  let picked = 0, competencyMarks = 0, totalPicked = 0;
  const used = new Set<string>();
  const usedFp = new Set<string>();
  const rationale: Record<string, string> = {};

  const score = (q: Question) => {
    const ch = chById.get(q.chapterId!)!;
    const st = stats.get(ch.id);
    const freq = st ? st.marks / paperCount / maxFreq : 0;
    const gap = st ? Math.min(1, (currentYear - st.last) / 4) : 1;
    const unit = ch.weightage / maxW;
    const weak = 1 - (mastery.get(ch.id) ?? 0.5);
    const deficit = (unitTarget.get(ch.unit) ?? 0) - (unitUsed.get(ch.unit) ?? 0);
    const unitBalance = deficit > 0 ? 0.3 * Math.min(1, deficit / 10) : -0.6;
    const share = picked ? diffCount[q.difficulty] / picked : 0;
    const diffBalance = share < diffTarget[q.difficulty] ? 0.1 : -0.1;
    const compShare = totalPicked ? competencyMarks / totalPicked : 0;
    const comp = q.competency ? (compShare < 0.5 ? 0.1 : -0.05) : compShare > 0.5 ? 0.05 : 0;
    const recent = exclude.has(q.id) ? -1.5 : 0;
    const s = w.freq * freq + w.gap * gap + w.unit * unit + w.weak * weak + unitBalance + diffBalance + comp + recent + rand() * 0.15;
    return { s, freq, gap, weak, ch };
  };

  const missing: GenResult['missing'] = [];
  const sections: Paper['sections'] = [];
  const usedCh = new Set<string>();
  for (const sec of blueprint.sections) {
    const ids: string[] = [];
    for (const slot of sec.slots) {
      for (let i = 0; i < slot.count; i++) {
        const inSlot = (q: Question) => !slot.chapters?.length || slot.chapters.includes(q.chapterId!);
        let candidates = pool.filter((q) => !used.has(q.id) && inSlot(q) && slot.types.includes(q.type) && q.marks === slot.marks);
        if (!candidates.length) candidates = pool.filter((q) => !used.has(q.id) && inSlot(q) && q.marks === slot.marks && q.type !== 'mcq' === !slot.types.includes('mcq'));
        if (slot.distinct) {
          // e.g. French grammar: each question tests a different topic, as in the board paper
          const other = candidates.filter((q) => !usedCh.has(q.chapterId!));
          if (other.length) candidates = other;
        }
        const fresh = candidates.filter((q) => !usedFp.has(q.stem.slice(0, 60)));
        if (fresh.length) candidates = fresh;
        if (!candidates.length) { missing.push({ section: sec.label, marks: slot.marks, types: slot.types }); continue; }
        let best = candidates[0], bestS = -Infinity, why = { freq: 0, gap: 0, weak: 0, ch: chById.get(best.chapterId!)! };
        for (const q of candidates) { const r = score(q); if (r.s > bestS) { bestS = r.s; best = q; why = r; } }
        used.add(best.id); usedFp.add(best.stem.slice(0, 60)); usedCh.add(best.chapterId!);
        ids.push(best.id);
        picked++; diffCount[best.difficulty]++; totalPicked += best.marks; if (best.competency) competencyMarks += best.marks;
        unitUsed.set(why.ch.unit, (unitUsed.get(why.ch.unit) ?? 0) + best.marks);
        const reasons = [];
        if (why.freq > 0.6) reasons.push('frequently examined chapter');
        if (why.gap >= 0.5) reasons.push('not asked recently, due for a repeat');
        if (why.weak > 0.5) reasons.push('one of your weaker chapters');
        if ((best.repeatCount ?? 1) > 1) reasons.push(`asked in ${best.repeatCount} different years`);
        if (best.competency) reasons.push('competency-based');
        rationale[best.id] = `${why.ch.title}: ${reasons.join('; ') || 'balances the unit weightage'}`;
      }
    }
    sections.push({ label: sec.label, title: sec.title, guideMin: sec.guideMin, questionIds: ids });
  }
  const totalMarks = sections.flatMap((s) => s.questionIds).reduce((s, id) => s + (pool.find((q) => q.id === id)?.marks ?? 0), 0);
  const label = kind === 'mock' ? 'Full mock' : 'Predicted paper';
  return {
    paper: {
      id: `${kind}-${subject.id}-${seed}`, subjectId: subject.id, kind, seed,
      title: `${label} · ${subject.name}`, durationMin: blueprint.durationMin, createdAt: Date.now(), sections, rationale,
    },
    missing, totalMarks,
  };
}

/** Chapter / mixed practice test: picks a type mix until the target marks are reached. */
export function buildPracticeTest(opts: {
  subject: Subject; chapterIds: string[]; pool: Question[]; targetMarks: number; durationMin: number;
  mastery: Map<string, number>; exclude?: Set<string>; seed?: number; kind?: PaperKind; title?: string;
}): Paper {
  const rand = rng(opts.seed ?? Date.now() % 1_000_000);
  const set = new Set(opts.chapterIds);
  const exclude = opts.exclude ?? new Set();
  const pool = opts.pool
    .filter((q) => q.subjectId === opts.subject.id && q.inSyllabus && q.chapterId && set.has(q.chapterId))
    .map((q) => ({ q, r: rand() + (exclude.has(q.id) ? 1.5 : 0) - (1 - (opts.mastery.get(q.chapterId!) ?? 0.5)) * 0.3 }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.q);
  // aim ~ 35% objective, rest written; small questions first, like the board paper
  const objective = pool.filter((q) => q.marks === 1);
  const written = pool.filter((q) => q.marks > 1);
  const chosen: Question[] = [];
  let marks = 0;
  const objTarget = Math.round(opts.targetMarks * 0.3);
  for (const q of objective) { if (marks >= objTarget) break; chosen.push(q); marks += q.marks; }
  for (const q of written) { if (marks + q.marks > opts.targetMarks) continue; chosen.push(q); marks += q.marks; if (marks >= opts.targetMarks) break; }
  for (const q of objective) { if (marks >= opts.targetMarks) break; if (!chosen.includes(q)) { chosen.push(q); marks += q.marks; } }
  chosen.sort((a, b) => a.marks - b.marks);
  const groups = new Map<number, string[]>();
  for (const q of chosen) (groups.get(q.marks) ?? groups.set(q.marks, []).get(q.marks)!).push(q.id);
  const letters = 'ABCDEFG';
  const sections = [...groups.entries()].map(([m, ids], i) => ({ label: letters[i], title: `${m}-mark questions`, questionIds: ids }));
  return {
    id: `${opts.kind ?? 'chapter'}-${opts.subject.id}-${Date.now()}`,
    subjectId: opts.subject.id, kind: opts.kind ?? 'chapter', title: opts.title ?? 'Practice test',
    durationMin: opts.durationMin, createdAt: Date.now(), sections,
  };
}

/** A paper's key: the board year ("2024") or the official sample paper session ("sqp2026_27"). Safe inside ids (no hyphens). */
export const paperKeyOf = (q: Question) => (q.source.kind === 'sqp' ? `sqp${(q.source.session ?? '').replace(/-/g, '_')}` : String(q.source.year ?? ''));
/** Human label for where a question comes from. */
export const sourceLabel = (q: Question) => (q.source.kind === 'sqp' ? `CBSE Sample Paper ${q.source.session}` : q.source.year ? `CBSE ${q.source.year}` : 'Practice');

/** Rebuild an actual past paper (or an official sample paper) in its original order and sections. */
export function pyqPaper(subject: Subject, year: number | string, pool: Question[], title?: string, durationMin = 180): Paper {
  const key = String(year);
  // Questions on chapters CBSE has deleted are skipped: they are not examinable in 2027.
  const qs = pool.filter((q) => q.subjectId === subject.id && q.inSyllabus && paperKeyOf(q) === key).sort((a, b) => (a.source.number ?? 0) - (b.source.number ?? 0));
  const isSqp = key.startsWith('sqp');
  const bySec = new Map<string, string[]>();
  for (const q of qs) { const k = (q.source.section || 'A').replace(/^section\s*/i, '').trim().toUpperCase().slice(0, 2) || 'A'; (bySec.get(k) ?? bySec.set(k, []).get(k)!).push(q.id); }
  return {
    id: `pyq-${subject.id}-${key}`, subjectId: subject.id, kind: 'pyq',
    title: title ?? (isSqp ? `${subject.name} · CBSE Sample Paper ${key.slice(3).replace('_', '-')}` : `${subject.name} · Board paper ${key}`),
    durationMin, createdAt: Date.now(), sections: [...bySec.entries()].map(([label, questionIds]) => ({ label, title: `Section ${label}`, questionIds })),
  };
}
