import type { Chapter, Subject } from '../data/types';

export const PRIOR = 0.55;

export interface Projection {
  subjectId: string; theory: number; low: number; mid: number; high: number;
  coverage: number; mocksUsed: number; units: { name: string; marks: number; mastery: number | null; expected: number }[];
}

/**
 * Projected board marks (out of 100) for one subject.
 * theory = Σ unit marks × unit mastery (unknown units use PRIOR), blended 50/50 with the
 * last-3 full-mock average once there are ≥ 2 mocks; plus internal marks.
 */
export function projectSubject(
  subject: Subject, chapters: Chapter[], mastery: Map<string, number>,
  mockPcts: number[], internal = 19,
): Projection {
  let covered = 0, totalW = 0, theory = 0;
  const units = subject.units.map((u) => {
    const chs = chapters.filter((c) => c.subjectId === subject.id && c.unit === u.name && c.weightage > 0);
    let num = 0, den = 0;
    for (const c of chs) { const m = mastery.get(c.id); if (m !== undefined) { num += m * c.weightage; den += c.weightage; } }
    const chW = chs.reduce((s, c) => s + c.weightage, 0) || 1;
    const known = den / chW;                       // fraction of unit with data
    const m = den ? num / den : null;
    const blended = m === null ? PRIOR : m * known + PRIOR * (1 - known);
    covered += known * u.marks; totalW += u.marks;
    theory += blended * u.marks;
    return { name: u.name, marks: u.marks, mastery: m, expected: blended * u.marks };
  });
  const theoryMax = subject.units.reduce((s, u) => s + u.marks, 0) || 80;
  const coverage = totalW ? covered / totalW : 0;
  const recent = mockPcts.slice(-3);
  let t = theory;
  if (recent.length >= 2) t = 0.5 * theory + 0.5 * (recent.reduce((a, b) => a + b, 0) / recent.length / 100) * theoryMax;
  const band = Math.max(2, 3 + (1 - coverage) * 12 - (recent.length >= 3 ? 1 : 0));
  const clamp = (x: number) => Math.max(0, Math.min(theoryMax, x));
  return {
    subjectId: subject.id, theory: t,
    low: clamp(t - band) + internal, mid: clamp(t) + internal, high: clamp(t + band) + internal,
    coverage, mocksUsed: recent.length, units,
  };
}

export function overall(projections: Projection[]) {
  if (!projections.length) return { low: 0, mid: 0, high: 0, coverage: 0 };
  const avg = (k: 'low' | 'mid' | 'high' | 'coverage') => projections.reduce((s, p) => s + p[k], 0) / projections.length;
  return { low: avg('low'), mid: avg('mid'), high: avg('high'), coverage: avg('coverage') };
}
