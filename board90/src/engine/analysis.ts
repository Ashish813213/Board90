import type { Attempt, Chapter, MistakeTag, Question, Response, StudySession, Task, PlanDay } from '../data/types';
import { chapterScores, DAY } from './mastery';
import { lostMarks } from './scoring';

/* ---------- Past-paper trends ---------- */

export function trendMatrix(pool: Question[], chapters: Chapter[]) {
  const years = [...new Set(pool.map((q) => q.source.year!).filter(Boolean))].sort();
  const rows = chapters.map((c) => {
    const byYear = years.map((y) => pool.filter((q) => q.chapterId === c.id && q.source.year === y).reduce((s, q) => s + q.marks, 0));
    const askedYears = years.filter((_, i) => byYear[i] > 0);
    const avg = years.length ? byYear.reduce((a, b) => a + b, 0) / years.length : 0;
    return { chapter: c, byYear, avg, last: askedYears[askedYears.length - 1] ?? null, total: byYear.reduce((a, b) => a + b, 0) };
  });
  return { years, rows };
}

/** Chapters with a solid track record that skipped the most recent paper(s). */
export function overdue(matrix: ReturnType<typeof trendMatrix>) {
  const latest = matrix.years[matrix.years.length - 1];
  return matrix.rows
    .filter((r) => r.avg >= 2 && r.last !== null && r.last < latest)
    .map((r) => ({ ...r, gap: latest - (r.last ?? latest) }))
    .sort((a, b) => b.avg * b.gap - a.avg * a.gap);
}

export function mostRepeated(pool: Question[], n = 15) {
  const seen = new Set<string>();
  return pool
    .filter((q) => (q.repeatCount ?? 1) > 1)
    .sort((a, b) => (b.repeatCount ?? 1) - (a.repeatCount ?? 1) || b.marks - a.marks)
    .filter((q) => { const k = q.stem.slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, n);
}

/* ---------- The student's attempts ---------- */

export type Breakdown = { key: string; label: string; lost: number; max: number; got: number }[];

export function attemptBreakdown(responses: Response[], qById: Map<string, Question>, chById: Map<string, Chapter>) {
  const group = (fn: (r: Response) => { key: string; label: string } | null): Breakdown => {
    const m = new Map<string, { key: string; label: string; lost: number; max: number; got: number }>();
    for (const r of responses) {
      if (r.marksAwarded == null) continue;
      const k = fn(r); if (!k) continue;
      const e = m.get(k.key) ?? { ...k, lost: 0, max: 0, got: 0 };
      e.lost += lostMarks(r); e.max += r.marks; e.got += r.marksAwarded;
      m.set(k.key, e);
    }
    return [...m.values()].sort((a, b) => b.lost - a.lost);
  };
  const byTag = new Map<MistakeTag, number>();
  for (const r of responses) {
    const lost = lostMarks(r);
    if (!lost) continue;
    const tags = r.mistakeTags.length ? r.mistakeTags : (['untagged'] as unknown as MistakeTag[]);
    for (const t of tags) byTag.set(t, (byTag.get(t) ?? 0) + lost / tags.length);
  }
  const easy: MistakeTag[] = ['silly', 'presentation', 'incomplete_steps', 'misread', 'calculation'];
  const recoverable = responses
    .filter((r) => lostMarks(r) > 0 && r.mistakeTags.some((t) => easy.includes(t)))
    .map((r) => ({ r, q: qById.get(r.questionId), lost: lostMarks(r) }))
    .sort((a, b) => b.lost - a.lost);
  return {
    bySection: group((r) => { const q = qById.get(r.questionId); return q ? { key: `${q.marks}`, label: `${q.marks}-mark questions` } : null; }),
    byType: group((r) => ({ key: r.type, label: r.type })),
    byChapter: group((r) => r.chapterId ? { key: r.chapterId, label: chById.get(r.chapterId)?.title ?? r.chapterId } : null),
    byTag: [...byTag.entries()].map(([tag, lost]) => ({ tag, lost })).sort((a, b) => b.lost - a.lost),
    recoverable,
    recoverableMarks: recoverable.reduce((s, x) => s + x.lost, 0),
  };
}

export function timeVsGuide(attempt: Attempt, sections: { label: string; guideMin?: number; questionIds: string[] }[]) {
  return sections.map((s) => ({
    label: s.label,
    guideMin: s.guideMin ?? null,
    spentMin: s.questionIds.reduce((t, id) => t + (attempt.timePerQuestion[id] ?? 0), 0) / 60,
  }));
}

/* ---------- Tracking ---------- */

export function minutesByDay(sessions: StudySession[], from: string, to: string) {
  const m = new Map<string, Record<string, number>>();
  for (const s of sessions) {
    if (s.date < from || s.date > to) continue;
    const d = m.get(s.date) ?? {};
    d[s.subjectId] = (d[s.subjectId] ?? 0) + s.minutes;
    m.set(s.date, d);
  }
  return m;
}

export function streak(activeDates: Set<string>, today: string) {
  let n = 0;
  const d = new Date(today + 'T00:00:00Z');
  // today counts if active; otherwise start from yesterday
  if (!activeDates.has(today)) d.setUTCDate(d.getUTCDate() - 1);
  while (activeDates.has(d.toISOString().slice(0, 10))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

export function planAdherence(days: PlanDay[], from: string, to: string) {
  let planned = 0, done = 0, plannedMin = 0, doneMin = 0;
  const missed: Task[] = [];
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    for (const t of d.tasks) {
      planned++; plannedMin += t.estMin;
      if (t.done) { done++; doneMin += t.estMin; } else missed.push(t);
    }
  }
  return { planned, done, plannedMin, doneMin, rate: planned ? done / planned : 0, missed };
}

/** Mastery as it was at time t (recomputed from responses up to t). */
export function masteryAt(responses: Response[], t: number) {
  const s = chapterScores(responses.filter((r) => r.at <= t), t);
  return new Map([...s].map(([k, v]) => [k, v.den ? v.num / v.den : 0]));
}

export interface WeeklyReport {
  from: string; to: string; minutes: number; prevMinutes: number; sessions: number;
  tasksDone: number; tasksPlanned: number; questions: number; accuracy: number | null;
  mocks: { title: string; pct: number }[];
  risers: { chapter: Chapter; from: number; to: number }[];
  fallers: { chapter: Chapter; from: number; to: number }[];
  weakest: { chapter: Chapter; score: number }[];
  topMistake: { tag: string; lost: number } | null;
  sentences: string[];
}

export function weeklyReport(opts: {
  to: string; sessions: StudySession[]; responses: Response[]; attempts: Attempt[]; plan: PlanDay[];
  chapters: Chapter[]; tagLabel: (t: string) => string;
}): WeeklyReport {
  const toT = new Date(opts.to + 'T23:59:59').getTime();
  const fromT = toT - 7 * DAY + 1000;
  const from = new Date(fromT).toISOString().slice(0, 10);
  const prevFromT = fromT - 7 * DAY;
  const inRange = (t: number, a: number, b: number) => t >= a && t <= b;
  const ses = opts.sessions.filter((s) => inRange(s.start, fromT, toT));
  const prevSes = opts.sessions.filter((s) => inRange(s.start, prevFromT, fromT));
  const minutes = ses.reduce((a, s) => a + s.minutes, 0);
  const prevMinutes = prevSes.reduce((a, s) => a + s.minutes, 0);
  const resp = opts.responses.filter((r) => inRange(r.at, fromT, toT) && r.marksAwarded != null);
  const max = resp.reduce((a, r) => a + r.marks, 0);
  const got = resp.reduce((a, r) => a + (r.marksAwarded ?? 0), 0);
  const adh = planAdherence(opts.plan, from, opts.to);
  const mocks = opts.attempts
    .filter((a) => (a.kind === 'mock' || a.kind === 'predicted' || a.kind === 'pyq') && a.status === 'marked' && a.submittedAt && inRange(a.submittedAt, fromT, toT))
    .map((a) => ({ title: a.title, pct: a.maxScore ? ((a.score ?? 0) / a.maxScore) * 100 : 0 }));
  const before = masteryAt(opts.responses, fromT);
  const after = masteryAt(opts.responses, toT);
  const changes = opts.chapters
    .filter((c) => after.has(c.id))
    .map((c) => ({ chapter: c, from: before.get(c.id) ?? 0, to: after.get(c.id)!, had: before.has(c.id) }));
  const risers = changes.filter((c) => c.to - c.from >= 0.05).sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 5);
  const fallers = changes.filter((c) => c.had && c.from - c.to >= 0.05).sort((a, b) => (b.from - b.to) - (a.from - a.to)).slice(0, 5);
  const weakest = changes.sort((a, b) => a.to - b.to).slice(0, 5).map((c) => ({ chapter: c.chapter, score: c.to }));
  const tagLoss = new Map<string, number>();
  for (const r of resp) { const l = lostMarks(r); for (const t of r.mistakeTags) tagLoss.set(t, (tagLoss.get(t) ?? 0) + l / r.mistakeTags.length); }
  const topTag = [...tagLoss.entries()].sort((a, b) => b[1] - a[1])[0];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const h = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

  const sentences: string[] = [];
  sentences.push(`Studied ${h(minutes)} this week${prevMinutes ? ` (${minutes >= prevMinutes ? 'up' : 'down'} from ${h(prevMinutes)} last week)` : ''} across ${ses.length} logged sessions.`);
  if (adh.planned) sentences.push(`Completed ${adh.done} of ${adh.planned} planned tasks (${pct(adh.rate)}).`);
  if (resp.length) sentences.push(`Answered ${resp.length} questions with ${pct(got / max)} of marks scored.`);
  for (const m of mocks) sentences.push(`${m.title}: ${Math.round(m.pct)}%.`);
  for (const r of risers.slice(0, 3)) sentences.push(`${r.chapter.title} rose from ${pct(r.from)} to ${pct(r.to)}.`);
  for (const f of fallers.slice(0, 2)) sentences.push(`${f.chapter.title} slipped from ${pct(f.from)} to ${pct(f.to)}, so it needs revision.`);
  if (topTag) sentences.push(`Most marks were lost to "${opts.tagLabel(topTag[0])}" (${Math.round(topTag[1] * 10) / 10} marks).`);
  if (!ses.length && !resp.length) sentences.push('No study activity was logged this week.');

  return {
    from, to: opts.to, minutes, prevMinutes, sessions: ses.length, tasksDone: adh.done, tasksPlanned: adh.planned,
    questions: resp.length, accuracy: max ? got / max : null, mocks, risers, fallers, weakest,
    topMistake: topTag ? { tag: topTag[0], lost: topTag[1] } : null, sentences,
  };
}

export function toCSV(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
}
