import { db, getSettings, logEvent, todayISO, uid } from './db';
import { chapters, questionById, subjects } from './content';
import { MISTAKE_TAGS, type Attempt, type MistakeTag, type Paper, type PlanDay, type Response, type Settings, type StudySession } from './types';
import { ai } from '../lib/platform';
import { autoMarks, isAuto, pointsToMarks, schemeFor } from '../engine/scoring';
import { updateMastery } from '../engine/mastery';
import { buildPlan, replan, type PlanDiff } from '../engine/planner';

export async function savePaper(p: Paper) { await db.papers.put(p); return p; }

export async function startAttempt(paper: Paper): Promise<Attempt> {
  await db.papers.put(paper);
  const a: Attempt = {
    id: uid(), paperId: paper.id, subjectId: paper.subjectId, kind: paper.kind, title: paper.title,
    startedAt: Date.now(), timePerQuestion: {}, status: 'in_progress',
  };
  await db.attempts.put(a);
  const ids = paper.sections.flatMap((s) => s.questionIds);
  await db.responses.bulkPut(ids.map((qid) => {
    const q = questionById.get(qid)!;
    return {
      id: `${a.id}:${qid}`, attemptId: a.id, questionId: qid, chapterId: q?.chapterId ?? null, subjectId: paper.subjectId,
      type: q?.type ?? 'sa', marks: q?.marks ?? 0, selectedOption: null, typedAnswer: '', awardedPoints: [],
      marksAwarded: null, mistakeTags: [], flagged: false, at: Date.now(),
    } satisfies Response;
  }));
  await logEvent({ kind: 'test_started', subjectId: paper.subjectId, refId: a.id, detail: paper.title });
  return a;
}

export async function updateResponse(id: string, patch: Partial<Response>) { await db.responses.update(id, patch); }

export async function addTime(attemptId: string, qid: string, seconds: number) {
  const a = await db.attempts.get(attemptId);
  if (!a) return;
  a.timePerQuestion[qid] = (a.timePerQuestion[qid] ?? 0) + seconds;
  await db.attempts.update(attemptId, { timePerQuestion: a.timePerQuestion });
}

/** Submit: auto-mark objective questions; written ones wait for self / parent marking. */
export async function submitAttempt(attemptId: string) {
  const a = await db.attempts.get(attemptId);
  if (!a) return;
  const rs = await db.responses.where('attemptId').equals(attemptId).toArray();
  let needsMarking = false;
  for (const r of rs) {
    const q = questionById.get(r.questionId);
    if (!q) continue;
    if (isAuto(q)) {
      const m = autoMarks(q, r.selectedOption, r.usedAlternative);
      const tags: MistakeTag[] = r.selectedOption == null ? ['not_attempted'] : r.mistakeTags;
      await db.responses.update(r.id, { marksAwarded: m, awardedPoints: m ? [0] : [], mistakeTags: m ? [] : tags, at: Date.now() });
    } else needsMarking = true;
  }
  const now = Date.now();
  await db.attempts.update(attemptId, { submittedAt: now, status: needsMarking ? 'awaiting_marking' : 'marked' });
  // log the time spent as a study session
  const minutes = Math.max(1, Math.round((now - a.startedAt) / 60000));
  await logSession({ subjectId: a.subjectId, minutes: Math.min(minutes, 240), activity: `Test: ${a.title}`, start: a.startedAt, end: now });
  if (!needsMarking) await finalizeAttempt(attemptId, 'self');
  return needsMarking;
}

export async function markWritten(r: Response, awarded: number[], tags: MistakeTag[], feedback?: string) {
  const q = questionById.get(r.questionId);
  if (!q) return;
  const pts = schemeFor(q, r.usedAlternative);
  const marks = pointsToMarks(pts, awarded, q.marks);
  await db.responses.update(r.id, { awardedPoints: awarded, marksAwarded: marks, mistakeTags: marks >= q.marks ? [] : tags, ...(feedback ? { aiFeedback: feedback } : {}), at: Date.now() });
}

export async function finalizeAttempt(attemptId: string, by: 'self' | 'parent' | 'ai') {
  const rs = await db.responses.where('attemptId').equals(attemptId).toArray();
  for (const r of rs) if (r.marksAwarded == null) await db.responses.update(r.id, { marksAwarded: 0, mistakeTags: r.mistakeTags.length ? r.mistakeTags : ['not_attempted'] });
  const fresh = await db.responses.where('attemptId').equals(attemptId).toArray();
  const score = fresh.reduce((s, r) => s + (r.marksAwarded ?? 0), 0);
  const maxScore = fresh.reduce((s, r) => s + r.marks, 0);
  const a = await db.attempts.get(attemptId);
  await db.attempts.update(attemptId, { status: 'marked', markedAt: Date.now(), markedBy: by, score, maxScore });
  await recomputeMastery(fresh);
  await logEvent({ kind: 'test_marked', subjectId: a?.subjectId, refId: attemptId, detail: `${a?.title}: ${score}/${maxScore}` });
  await markTaskForAttempt(a);
}

async function markTaskForAttempt(a?: Attempt) {
  if (!a) return;
  const day = await db.plan.get(todayISO());
  if (!day) return;
  const want = a.kind === 'mock' || a.kind === 'predicted' || a.kind === 'pyq' ? 'mock' : a.kind === 'mixed' ? 'test' : 'practice';
  const t = day.tasks.find((t) => !t.done && t.kind === want && t.subjectId === a.subjectId);
  if (t) { t.done = true; t.doneAt = Date.now(); await db.plan.put(day); }
}

export async function recomputeMastery(session: Response[] = []) {
  const all = (await db.responses.toArray()).filter((r) => r.marksAwarded != null);
  const prev = new Map((await db.mastery.toArray()).map((m) => [m.chapterId, m]));
  const rows = updateMastery(prev, all, session);
  await db.mastery.bulkPut(rows);
}

export async function deleteAttempt(id: string) {
  await db.responses.where('attemptId').equals(id).delete();
  await db.attempts.delete(id);
  await recomputeMastery();
}

/* ---------- Study sessions / tracking ---------- */

export async function logSession(s: Omit<StudySession, 'id' | 'date' | 'start' | 'end'> & { start?: number; end?: number }) {
  const end = s.end ?? Date.now();
  const start = s.start ?? end - s.minutes * 60000;
  const row: StudySession = { id: uid(), date: todayISO(new Date(start)), start, end, minutes: Math.round(s.minutes), subjectId: s.subjectId, chapterId: s.chapterId, activity: s.activity };
  await db.sessions.add(row);
  await logEvent({ kind: 'study', subjectId: s.subjectId, refId: s.chapterId, detail: s.activity, minutes: row.minutes });
  return row;
}

/* ---------- Plan ---------- */

export async function masteryMap() {
  return new Map((await db.mastery.toArray()).map((m) => [m.chapterId, m.score]));
}

export function planInputs(s: Settings) {
  const subs = subjects.filter((x) => s.subjects.includes(x.id));
  const examDates = Object.fromEntries(subs.map((x) => [x.id, s.examDates[x.id]]).filter(([, d]) => d));
  return { subjects: subs, examDates, chapters, dailyMinutes: s.dailyMinutes };
}

export async function generatePlan(): Promise<PlanDay[]> {
  const s = await getSettings();
  const days = buildPlan({ ...planInputs(s), start: todayISO(), mastery: await masteryMap() });
  await db.plan.clear();
  await db.plan.bulkPut(days);
  await db.settings.update('settings', { planStart: todayISO() });
  await logEvent({ kind: 'plan_generated', detail: `${days.length} days` });
  return days;
}

export async function replanFromToday(): Promise<PlanDiff> {
  const s = await getSettings();
  const old = await db.plan.toArray();
  const { days, diff } = replan(old, { ...planInputs(s), mastery: await masteryMap() }, todayISO());
  await db.plan.clear();
  await db.plan.bulkPut(days);
  await logEvent({ kind: 'plan_replanned', detail: `${diff.moved} moved, ${diff.added} added, ${diff.removed} removed` });
  return diff;
}

export async function toggleTask(date: string, taskId: string) {
  const day = await db.plan.get(date);
  if (!day) return;
  const t = day.tasks.find((x) => x.id === taskId);
  if (!t) return;
  t.done = !t.done;
  t.doneAt = t.done ? Date.now() : undefined;
  await db.plan.put(day);
  if (t.done) await logEvent({ kind: 'task_done', subjectId: t.subjectId, refId: t.id, detail: t.title, minutes: t.estMin });
}

/** One-time upgrade: switch French on for existing profiles (it is the second language), then rebuild the plan. */
export async function ensureFrench() {
  const s = await getSettings();
  if (s.autoAdded?.includes('french') || !subjects.some((x) => x.id === 'french')) return;
  const add = !s.subjects.includes('french');
  await db.settings.update('settings', {
    autoAdded: [...(s.autoAdded ?? []), 'french'],
    ...(add ? { subjects: [...s.subjects, 'french'], secondLanguage: 'french' as const } : {}),
  });
  if (add && s.onboarded) await generatePlan();
}

export async function saveSettings(patch: Partial<Settings>) {
  await getSettings();
  await db.settings.update('settings', patch);
}

/** Ask the AI examiner to mark one written answer (typed text and/or photos) against the CBSE marking scheme. */
export async function aiGradeResponse(r: Response) {
  const q = questionById.get(r.questionId);
  if (!q) return;
  const pts = schemeFor(q, r.usedAlternative);
  const typed = r.typedAnswer?.trim() ?? '';
  const images = r.answerImages ?? [];
  if (!typed && !images.length) {
    await db.responses.update(r.id, { awardedPoints: [], marksAwarded: 0, mistakeTags: ['not_attempted'], aiFeedback: 'No answer was typed or photographed, so there was nothing to mark.', at: Date.now() });
    return;
  }
  const alt = r.usedAlternative && q.alternative;
  const res = await ai<{ awarded: number[]; feedback: string; tags: MistakeTag[] }>('grade', {
    stem: alt ? q.alternative!.stem : q.stem, marks: q.marks, points: pts,
    modelAnswer: alt ? q.alternative!.modelAnswer : q.modelAnswer, studentAnswer: typed, images,
  });
  const awarded = [...new Set(res.awarded.filter((i) => i >= 0 && i < pts.length))];
  const tags = res.tags.filter((t) => MISTAKE_TAGS.some((m) => m.id === t));
  const marks = pointsToMarks(pts, awarded, q.marks);
  await markWritten(r, awarded, marks < q.marks && !tags.length ? ['concept'] : tags, res.feedback || ' ');
}

/** Mark every unmarked written answer with the AI examiner (3 at a time), then finalise the test. */
export async function aiMarkAttempt(attemptId: string, onProgress?: (done: number, total: number) => void) {
  const rs = await db.responses.where('attemptId').equals(attemptId).toArray();
  const todo = rs.filter((r) => { const q = questionById.get(r.questionId); return q && !isAuto(q) && r.marksAwarded == null; });
  let done = 0;
  const failures: string[] = [];
  onProgress?.(0, todo.length);
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try { await aiGradeResponse(r); } catch (e) { failures.push((e as Error).message); }
      onProgress?.(++done, todo.length);
    }
  }));
  if (failures.length) throw new Error(`${failures.length} answer(s) could not be marked: ${failures[0]}`);
  await finalizeAttempt(attemptId, 'ai');
}
