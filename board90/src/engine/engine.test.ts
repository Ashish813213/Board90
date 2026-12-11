import { describe, expect, it } from 'vitest';
import { blueprints, chapters, questions, subjects } from '../data/content';
import type { Question, Response } from '../data/types';
import { autoMarks, pointsToMarks } from './scoring';
import { chapterScores, nextBox, updateMastery, DAY } from './mastery';
import { projectSubject } from './projection';
import { generatePaper, buildPracticeTest, pyqPaper } from './generator';
import { buildPlan, diffPlans, replan, daysBetween } from './planner';
import { streak, weeklyReport } from './analysis';

const now = new Date('2026-11-21T12:00:00Z').getTime();
const resp = (p: Partial<Response>): Response => ({
  id: Math.random().toString(), attemptId: 'a', questionId: 'q', chapterId: 'm-real', subjectId: 'maths', type: 'sa', marks: 3,
  awardedPoints: [], marksAwarded: 3, mistakeTags: [], flagged: false, at: now, ...p,
});

describe('scoring', () => {
  const q = { marks: 1, correctOption: 2, alternative: null } as unknown as Question;
  it('auto-marks MCQs', () => {
    expect(autoMarks(q, 2)).toBe(1);
    expect(autoMarks(q, 1)).toBe(0);
    expect(autoMarks(q, null)).toBe(0);
  });
  it('sums ticked points, rounds to 0.5 and caps', () => {
    const pts = [{ text: 'a', marks: 1 }, { text: 'b', marks: 0.5 }, { text: 'c', marks: 1.5 }];
    expect(pointsToMarks(pts, [0, 1], 3)).toBe(1.5);
    expect(pointsToMarks(pts, [0, 1, 2, 2], 3)).toBe(3);
    expect(pointsToMarks(pts, [0, 2], 2)).toBe(2);
  });
});

describe('mastery', () => {
  it('weights recent answers more', () => {
    const s = chapterScores([resp({ marksAwarded: 0, at: now - 60 * DAY }), resp({ marksAwarded: 3, at: now })], now).get('m-real')!;
    expect(s.num / s.den).toBeGreaterThan(0.9);
  });
  it('leitner promotes, keeps and resets', () => {
    expect(nextBox(2, 0.9)).toBe(3);
    expect(nextBox(5, 1)).toBe(5);
    expect(nextBox(3, 0.6)).toBe(3);
    expect(nextBox(4, 0.3)).toBe(1);
  });
  it('schedules next review from the box', () => {
    const r = [resp({})];
    const rows = updateMastery(new Map(), r, r, now);
    expect(rows[0].box).toBe(2);
    expect(rows[0].nextReview).toBe(now + 2 * DAY);
  });
});

describe('projection', () => {
  const maths = subjects.find((s) => s.id === 'maths')!;
  it('uses the prior when nothing is measured', () => {
    const p = projectSubject(maths, chapters, new Map(), [], 19);
    expect(Math.round(p.mid)).toBe(Math.round(0.55 * 80 + 19));
    expect(p.coverage).toBe(0);
  });
  it('perfect mastery everywhere projects 99', () => {
    const m = new Map(chapters.filter((c) => c.subjectId === 'maths').map((c) => [c.id, 1]));
    const p = projectSubject(maths, chapters, m, [], 19);
    expect(p.mid).toBeCloseTo(99);
    expect(p.coverage).toBeCloseTo(1);
  });
  it('blends mocks once there are two', () => {
    const m = new Map(chapters.filter((c) => c.subjectId === 'maths').map((c) => [c.id, 1]));
    const p = projectSubject(maths, chapters, m, [50, 50], 19);
    expect(p.mid).toBeCloseTo(0.5 * 80 + 0.5 * 40 + 19);
  });
});

describe('content', () => {
  it('has extracted questions for every subject', () => {
    for (const s of subjects) expect(questions.filter((q) => q.subjectId === s.id).length).toBeGreaterThan(50);
  });
  it('tags in-syllabus questions to known chapters', () => {
    const ids = new Set(chapters.map((c) => c.id));
    for (const q of questions) if (q.inSyllabus) expect(ids.has(q.chapterId!)).toBe(true);
  });
});

describe('paper generator', () => {
  for (const s of subjects) {
    it(`builds a blueprint-exact ${s.id} paper`, () => {
      const bp = blueprints.get(s.blueprintId)!;
      const r = generatePaper({ subject: s, blueprint: bp, chapters, pool: questions, mastery: new Map(), seed: 42, currentYear: 2027 });
      const count = bp.sections.reduce((a, x) => a + x.slots.reduce((b, y) => b + y.count, 0), 0);
      expect(r.missing).toEqual([]);
      expect(r.totalMarks).toBe(bp.totalMarks);
      expect(r.paper.sections.flatMap((x) => x.questionIds).length).toBe(count);
      expect(new Set(r.paper.sections.flatMap((x) => x.questionIds)).size).toBe(count);
    });
  }
  it('is reproducible from its seed', () => {
    const s = subjects[0], bp = blueprints.get(s.blueprintId)!;
    const a = generatePaper({ subject: s, blueprint: bp, chapters, pool: questions, mastery: new Map(), seed: 7 });
    const b = generatePaper({ subject: s, blueprint: bp, chapters, pool: questions, mastery: new Map(), seed: 7 });
    expect(a.paper.sections).toEqual(b.paper.sections);
  });
  it('maths full mock is 38 questions / 80 marks', () => {
    const s = subjects.find((x) => x.id === 'maths')!;
    const r = generatePaper({ subject: s, blueprint: blueprints.get('maths')!, chapters, pool: questions, mastery: new Map(), kind: 'mock', seed: 1 });
    expect(r.paper.sections.flatMap((x) => x.questionIds).length).toBe(38);
    expect(r.totalMarks).toBe(80);
  });
  it('practice tests stay within target marks and chapters', () => {
    const s = subjects.find((x) => x.id === 'science')!;
    const p = buildPracticeTest({ subject: s, chapterIds: ['s-elec'], pool: questions, targetMarks: 25, durationMin: 55, mastery: new Map(), seed: 3 });
    const qs = p.sections.flatMap((x) => x.questionIds).map((id) => questions.find((q) => q.id === id)!);
    expect(qs.every((q) => q.chapterId === 's-elec')).toBe(true);
    expect(qs.reduce((a, q) => a + q.marks, 0)).toBeLessThanOrEqual(25);
  });
  it('rebuilds a past paper', () => {
    const s = subjects.find((x) => x.id === 'maths')!;
    const p = pyqPaper(s, 2024, questions);
    expect(p.sections.flatMap((x) => x.questionIds).length).toBe(38);
  });
});

describe('planner', () => {
  const examDates = { maths: '2027-02-17', science: '2027-02-22', english: '2027-02-26', french: '2027-03-06', sst: '2027-03-08' };
  const inp = { start: '2026-11-21', examDates, subjects, chapters, mastery: new Map<string, number>(), dailyMinutes: { weekday: 180, weekend: 300 } };
  const plan = buildPlan(inp);
  it('covers every day until the last exam', () => {
    expect(plan[0].date).toBe('2026-11-21');
    expect(plan[plan.length - 1].date).toBe('2027-03-08');
    expect(plan.length).toBe(daysBetween('2026-11-21', '2027-03-08') + 1);
  });
  it('never exceeds the daily limit', () => {
    for (const d of plan) {
      const dow = new Date(d.date + 'T00:00:00Z').getUTCDay();
      const cap = dow === 0 || dow === 6 ? 300 : 180;
      expect(d.tasks.reduce((a, t) => a + t.estMin, 0)).toBeLessThanOrEqual(cap);
    }
  });
  it('schedules every chapter at least once and weekly mocks later', () => {
    const keys = new Set(plan.flatMap((d) => d.tasks.map((t) => t.refId.split(/[#@]/)[0])));
    for (const c of chapters.filter((c) => c.weightage > 0)) expect(keys.has(c.id)).toBe(true);
    expect(plan.filter((d) => d.tasks.some((t) => t.kind === 'mock')).length).toBeGreaterThan(8);
  });
  it('replans after a missed day and reports a diff', () => {
    const { days, diff } = replan(plan, inp, '2026-11-23');
    expect(days.find((d) => d.date === '2026-11-21')).toBeTruthy();
    expect(diff.moved + diff.added).toBeGreaterThan(0);
    expect(diffPlans(plan, plan, '2026-11-21')).toEqual({ moved: 0, added: 0, removed: 0 });
  });
});

describe('tracking', () => {
  it('counts streaks', () => {
    expect(streak(new Set(['2026-11-19', '2026-11-20', '2026-11-21']), '2026-11-21')).toBe(3);
    expect(streak(new Set(['2026-11-19', '2026-11-20']), '2026-11-21')).toBe(2);
    expect(streak(new Set(['2026-11-18']), '2026-11-21')).toBe(0);
  });
  it('writes a weekly report', () => {
    const r = weeklyReport({
      to: '2026-11-21',
      sessions: [{ id: '1', date: '2026-11-20', start: now - DAY, end: now - DAY + 3600_000, minutes: 60, subjectId: 'maths', activity: 'x' }],
      responses: [resp({ at: now - DAY, marksAwarded: 1, mistakeTags: ['silly'] })], attempts: [], plan: [], chapters, tagLabel: (t) => t,
    });
    expect(r.minutes).toBe(60);
    expect(r.accuracy).toBeCloseTo(1 / 3);
    expect(r.sentences.join(' ')).toContain('silly');
  });
});
