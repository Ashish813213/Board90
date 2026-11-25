import type { Chapter, PlanDay, Subject, Task, TaskKind } from '../data/types';

export const PHASES = ['Learn & close gaps', 'Practice', 'Full-mock cycle', 'Final revision', 'Exam period'] as const;

export interface PlanInput {
  start: string;                              // ISO date (inclusive)
  examDates: Record<string, string>;          // subjectId -> ISO date
  subjects: Subject[];
  chapters: Chapter[];
  mastery: Map<string, number>;
  dailyMinutes: { weekday: number; weekend: number };
  completed?: Set<string>;                    // task keys already done (kind:refId)
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(s + 'T00:00:00Z');
const addDays = (s: string, n: number) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
export const taskKey = (t: Pick<Task, 'kind' | 'refId'>) => `${t.kind}:${t.refId}`;

const MIN: Record<TaskKind, number> = { learn: 45, practice: 30, revise: 15, test: 45, mock: 180, review_mistakes: 30, buffer: 30 };

export function phaseFor(date: string, firstExam: string) {
  const d = daysBetween(date, firstExam);
  if (d < 0) return PHASES[4];
  if (d <= 5) return PHASES[3];
  if (d <= 21) return PHASES[2];
  if (d <= 49) return PHASES[1];
  return PHASES[0];
}

/**
 * Backward-planned daily schedule from `start` until the last exam.
 * - Learn phase: every chapter gets learn + practice (weak chapters, mastery < 0.6, get a second practice).
 * - Spaced revision 1, 3, 7, 14 days after each learn task.
 * - Saturday: mistake review; Sunday: full mock (from the practice phase on); Wednesday is a lighter buffer day.
 * - Daily minutes never exceed the limit.
 */
export function buildPlan(inp: PlanInput): PlanDay[] {
  const subj = inp.subjects.filter((s) => inp.examDates[s.id]).sort((a, b) => inp.examDates[a.id].localeCompare(inp.examDates[b.id]));
  if (!subj.length) return [];
  const firstExam = inp.examDates[subj[0].id];
  const lastExam = inp.examDates[subj[subj.length - 1].id];
  const done = inp.completed ?? new Set<string>();
  const m = (id: string) => inp.mastery.get(id) ?? 0.5;

  // Learn queue: interleave subjects (round-robin, earliest exam first), chapters by priority.
  const perSubject = subj.map((s) =>
    inp.chapters.filter((c) => c.subjectId === s.id && c.weightage > 0)
      .sort((a, b) => b.weightage * (1 - m(b.id)) - a.weightage * (1 - m(a.id))),
  );
  const queue: Task[] = [];
  for (let i = 0; perSubject.some((l) => l.length > i); i++) {
    for (const list of perSubject) {
      const c = list[i];
      if (!c) continue;
      const mk = (kind: TaskKind, title: string, suffix = ''): Task =>
        ({ id: '', kind, subjectId: c.subjectId, refId: c.id + suffix, title, estMin: MIN[kind], done: false });
      if (m(c.id) < 0.85) queue.push(mk('learn', `Study notes: ${c.title}`));
      queue.push(mk('practice', `Chapter test: ${c.title}`));
      if (m(c.id) < 0.6) queue.push(mk('practice', `Second practice: ${c.title}`, '#2'));
    }
  }
  const pending = queue.filter((t) => !done.has(taskKey(t)));
  const revisions = new Map<string, Task[]>();     // date -> revision tasks
  const scheduleRevision = (date: string, t: Task) => {
    for (const off of [1, 3, 7, 14]) {
      const d = addDays(date, off);
      const r: Task = { id: '', kind: 'revise', subjectId: t.subjectId, refId: `${t.refId}@${off}`, title: t.title.replace(/^Study notes: /, 'Revise: '), estMin: MIN.revise, done: false };
      (revisions.get(d) ?? revisions.set(d, []).get(d)!).push(r);
    }
  };

  const days: PlanDay[] = [];
  let mockTurn = 0;
  for (let date = inp.start; date <= lastExam; date = addDays(date, 1)) {
    const dow = parse(date).getUTCDay();             // 0 Sun … 6 Sat
    const weekend = dow === 0 || dow === 6;
    let cap = weekend ? inp.dailyMinutes.weekend : inp.dailyMinutes.weekday;
    const phase = phaseFor(date, firstExam);
    const tasks: Task[] = [];
    const add = (t: Task) => { if (t.estMin <= cap) { tasks.push({ ...t, id: `${date}:${taskKey(t)}` }); cap -= t.estMin; return true; } return false; };
    const examToday = subj.find((s) => inp.examDates[s.id] === date);
    const next = subj.find((s) => inp.examDates[s.id] >= date);

    if (examToday) {
      add({ id: '', kind: 'revise', subjectId: examToday.id, refId: `exam-morning-${examToday.id}`, title: `Exam day: ${examToday.name}. Formula sheet only, stay calm`, estMin: 20, done: false });
    } else if (phase === 'Exam period' || phase === 'Final revision') {
      const s = next!;
      const left = daysBetween(date, inp.examDates[s.id]);
      if (left === 1) add({ id: '', kind: 'revise', subjectId: s.id, refId: `last-night-${s.id}`, title: `Last-night revision: ${s.name}`, estMin: 90, done: false });
      else add({ id: '', kind: 'mock', subjectId: s.id, refId: `predicted-${s.id}-${date}`, title: `Predicted paper: ${s.name}`, estMin: MIN.mock, done: false });
      add({ id: '', kind: 'review_mistakes', subjectId: s.id, refId: `mistakes-${s.id}-${date}`, title: `Review mistakes: ${s.name}`, estMin: 30, done: false });
      for (const c of inp.chapters.filter((c) => c.subjectId === s.id && c.weightage > 0).sort((a, b) => m(a.id) - m(b.id)).slice(0, 3))
        add({ id: '', kind: 'revise', subjectId: s.id, refId: `${c.id}@final-${date}`, title: `Revise weak chapter: ${c.title}`, estMin: 25, done: false });
    } else {
      // revision first (spaced repetition)
      for (const r of (revisions.get(date) ?? []).slice(0, 3)) add(r);
      if (dow === 3) {
        add({ id: '', kind: 'buffer', subjectId: subj[0].id, refId: `buffer-${date}`, title: 'Buffer: catch up on anything missed', estMin: MIN.buffer, done: false });
        cap = Math.floor(cap * 0.5);
      }
      if (dow === 6 && daysBetween(inp.start, date) >= 6) add({ id: '', kind: 'review_mistakes', subjectId: subj[mockTurn % subj.length].id, refId: `mistakes-week-${date}`, title: 'Weekly mistake review', estMin: 30, done: false });
      if (dow === 0 && phase !== PHASES[0]) {
        const s = subj[mockTurn++ % subj.length];
        add({ id: '', kind: 'mock', subjectId: s.id, refId: `mock-${s.id}-${date}`, title: `Full mock (3 h): ${s.name}`, estMin: MIN.mock, done: false });
      }
      if (phase === PHASES[2] && dow !== 0 && dow % 2 === 0) {
        const s = subj[mockTurn++ % subj.length];
        add({ id: '', kind: 'mock', subjectId: s.id, refId: `mock-${s.id}-${date}`, title: `Full mock (3 h): ${s.name}`, estMin: MIN.mock, done: false });
      }
      // fill with the learn / practice queue
      while (pending.length && cap >= Math.min(...pending.slice(0, 3).map((t) => t.estMin))) {
        const idx = pending.findIndex((t) => t.estMin <= cap);
        if (idx < 0) break;
        const t = pending.splice(idx, 1)[0];
        add(t);
        if (t.kind === 'learn') scheduleRevision(date, t);
      }
      // mixed revision test if time is left in later phases
      if (phase !== PHASES[0] && cap >= MIN.test) {
        const s = subj[(daysBetween(inp.start, date)) % subj.length];
        add({ id: '', kind: 'test', subjectId: s.id, refId: `mixed-${s.id}-${date}`, title: `Mixed revision test: ${s.name}`, estMin: MIN.test, done: false });
      }
    }
    days.push({ date, phase, tasks });
  }
  return days;
}

export interface PlanDiff { moved: number; added: number; removed: number }

/** Compare two plans on their future tasks (by kind:refId). */
export function diffPlans(oldDays: PlanDay[], newDays: PlanDay[], from: string): PlanDiff {
  const index = (days: PlanDay[]) => {
    const m = new Map<string, string>();
    for (const d of days) if (d.date >= from) for (const t of d.tasks) m.set(taskKey(t), d.date);
    return m;
  };
  const a = index(oldDays), b = index(newDays);
  let moved = 0, added = 0, removed = 0;
  for (const [k, d] of b) { if (!a.has(k)) added++; else if (a.get(k) !== d) moved++; }
  for (const k of a.keys()) if (!b.has(k)) removed++;
  return { moved, added, removed };
}

/** Keep the past (and completed tasks), rebuild everything from `today`. */
export function replan(old: PlanDay[], inp: Omit<PlanInput, 'start' | 'completed'>, today: string) {
  const completed = new Set<string>();
  for (const d of old) for (const t of d.tasks) if (t.done) completed.add(taskKey(t));
  const past = old.filter((d) => d.date < today);
  const fresh = buildPlan({ ...inp, start: today, completed });
  // carry "done" flags for tasks already done today
  const todayOld = old.find((d) => d.date === today);
  if (todayOld && fresh[0]?.date === today) {
    const doneToday = todayOld.tasks.filter((t) => t.done);
    fresh[0].tasks = [...doneToday, ...fresh[0].tasks.filter((t) => !doneToday.some((x) => taskKey(x) === taskKey(t)))];
  }
  const days = [...past, ...fresh];
  return { days, diff: diffPlans(old, days, today) };
}
