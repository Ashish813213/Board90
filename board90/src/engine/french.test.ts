import { describe, expect, it } from 'vitest';
import { blueprints, chapters, paperFiles, questions, subjects } from '../data/content';
import { generatePaper, paperKeyOf, pyqPaper } from './generator';

const french = subjects.find((s) => s.id === 'french')!;

describe('French (018)', () => {
  it('every question id is unique across the whole bank', () => {
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
  });

  it('has board papers and official sample papers with complete answers', () => {
    const files = paperFiles.filter((f) => f.subjectId === 'french');
    expect(files.filter((f) => f.kind !== 'sqp').length).toBeGreaterThanOrEqual(14);
    expect(files.filter((f) => f.kind === 'sqp').length).toBe(5);
    for (const q of questions.filter((x) => x.subjectId === 'french')) {
      expect(q.modelAnswer.trim().length).toBeGreaterThan(20);
      const pts = q.markingScheme.points.reduce((a, p) => a + p.marks, 0);
      expect(pts).toBeCloseTo(q.marks, 5);
    }
  });

  it('predicted paper follows the CBSE pattern: 80 marks, verbs compulsory, six different grammar topics', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = generatePaper({ subject: french, blueprint: blueprints.get('french')!, chapters, pool: questions, mastery: new Map(), seed, currentYear: 2027 });
      expect(r.missing).toEqual([]);
      expect(r.totalMarks).toBe(80);
      const grammar = r.paper.sections.find((s) => s.label === 'C')!.questionIds.map((id) => questions.find((q) => q.id === id)!);
      expect(grammar).toHaveLength(6);
      expect(grammar[0].chapterId).toBe('fr-g-verbes');
      expect(new Set(grammar.map((q) => q.chapterId)).size).toBe(6);
    }
  });

  it('rebuilds an official sample paper by its key, separate from board years', () => {
    const key = 'sqp2026_27';
    const p = pyqPaper(french, key, questions);
    expect(p.id).toBe('pyq-french-sqp2026_27');
    const qs = p.sections.flatMap((s) => s.questionIds).map((id) => questions.find((q) => q.id === id)!);
    expect(qs.reduce((a, q) => a + q.marks, 0)).toBe(80);
    expect(qs.every((q) => paperKeyOf(q) === key && q.source.year === undefined)).toBe(true);
  });
});
