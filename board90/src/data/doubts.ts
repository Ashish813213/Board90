import { db, logEvent, uid } from './db';
import { chapterById, chapters, notes, questionById, subjectById } from './content';
import type { DoubtMessage, DoubtMode, DoubtThread } from './types';
import { ai } from '../lib/platform';

export interface DoubtSeed { title: string; context: string; subjectId: string | null; chapterId: string | null }

const CHAPTER_LIST = chapters.filter((c) => c.weightage > 0)
  .map((c) => `${c.id}: ${c.title} (${subjectById.get(c.subjectId)?.name ?? c.subjectId})`).join('\n');

/** Context when the student opens "Ask a doubt" from a question or a chapter. */
export function seedFromQuestion(qid: string): DoubtSeed | null {
  const q = questionById.get(qid);
  if (!q) return null;
  const year = q.source.year ? `CBSE ${q.source.year}, ` : '';
  return {
    title: `${year}${q.marks} mark question`,
    context: `Question (${year}${q.marks} marks):\n${q.stem}\n\nModel answer:\n${q.modelAnswer}`.slice(0, 3000),
    subjectId: q.subjectId, chapterId: q.chapterId,
  };
}
export function seedFromChapter(chapterId: string): DoubtSeed | null {
  const c = chapterById.get(chapterId);
  if (!c) return null;
  const concept = notes.get(chapterId)?.sections.find((s) => s.kind === 'concept')?.body ?? '';
  return { title: c.title, context: `Chapter: ${c.title} (${subjectById.get(c.subjectId)?.name})\n${concept}`.slice(0, 3000), subjectId: c.subjectId, chapterId };
}

const titleFrom = (text: string, images: number) =>
  text.trim() ? text.trim().replace(/\s+/g, ' ').slice(0, 70) + (text.trim().length > 70 ? '…' : '') : images ? 'Photo doubt' : 'Doubt';

export async function createThread(seed: DoubtSeed | null, first: { text: string; images: number }): Promise<string> {
  const now = Date.now();
  const t: DoubtThread = {
    id: uid(), title: titleFrom(first.text, first.images) || seed?.title || 'Doubt',
    subjectId: seed?.subjectId ?? null, chapterId: seed?.chapterId ?? null,
    createdAt: now, updatedAt: now, context: seed?.context, messages: [],
  };
  if (seed && !first.text.trim()) t.title = `${seed.title}: ${t.title}`;
  await db.doubts.put(t);
  return t.id;
}

/** Add the student's message, then get the tutor's answer. */
export async function askDoubt(threadId: string, msg: { text: string; images?: string[]; viaVoice?: boolean; mode: DoubtMode; subject?: string }) {
  const t = await db.doubts.get(threadId);
  if (!t) throw new Error('Doubt not found');
  const user: DoubtMessage = { id: uid(), role: 'user', text: msg.text.trim(), images: msg.images?.length ? msg.images : undefined, viaVoice: msg.viaVoice, mode: msg.mode, at: Date.now() };
  t.messages.push(user);
  t.updatedAt = Date.now();
  t.pending = true;
  await db.doubts.put(t);
  await logEvent({ kind: 'doubt_asked', subjectId: t.subjectId ?? undefined, refId: t.id, detail: `${msg.images?.length ? 'photo ' : ''}${msg.viaVoice ? 'voice ' : ''}${t.title}`.trim() });
  return answerThread(threadId, msg.mode, msg.subject);
}

/** Ask the AI about the thread's latest question (also used by Retry). */
export async function answerThread(threadId: string, mode: DoubtMode, subject?: string) {
  const t = await db.doubts.get(threadId);
  if (!t) return;
  t.messages = t.messages.filter((m) => !m.error);
  if (!t.pending) await db.doubts.update(threadId, { pending: true, messages: t.messages, updatedAt: Date.now() });
  const turns = t.messages.map((m) => ({ role: m.role, text: m.text, images: m.images }));
  let reply: DoubtMessage;
  try {
    const out = await ai<{ answer: string; subject: string; chapterId: string; followUps: string[] }>('doubt', {
      turns, mode, subject: subject || (t.subjectId ? subjectById.get(t.subjectId)?.name : ''), context: t.context, chapters: CHAPTER_LIST,
    });
    const ch = chapterById.has(out.chapterId) ? out.chapterId : null;
    reply = { id: uid(), role: 'assistant', text: out.answer, at: Date.now(), chapterId: ch, followUps: out.followUps };
    if (ch && !t.chapterId) t.chapterId = ch;
    if (!t.subjectId) t.subjectId = ch ? chapterById.get(ch)!.subjectId : subjectById.has(out.subject) ? out.subject : null;
  } catch (e) {
    reply = { id: uid(), role: 'assistant', text: '', at: Date.now(), error: (e as Error).message };
  }
  const fresh = (await db.doubts.get(threadId)) ?? t;
  fresh.messages = [...t.messages, reply];
  fresh.subjectId = t.subjectId; fresh.chapterId = t.chapterId;
  fresh.updatedAt = Date.now();
  fresh.pending = false;
  await db.doubts.put(fresh);
  return reply;
}

export async function deleteThread(id: string) { await db.doubts.delete(id); }
