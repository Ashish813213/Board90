import Dexie, { type Table } from 'dexie';
import type { ActivityEvent, Attempt, DoubtThread, Mastery, Paper, PlanDay, Response, Settings, StudySession } from './types';
import { examConfig } from './content';

export class Board90DB extends Dexie {
  settings!: Table<Settings, string>;
  papers!: Table<Paper, string>;
  attempts!: Table<Attempt, string>;
  responses!: Table<Response, string>;
  mastery!: Table<Mastery, string>;
  plan!: Table<PlanDay, string>;
  sessions!: Table<StudySession, string>;
  events!: Table<ActivityEvent, string>;
  doubts!: Table<DoubtThread, string>;

  constructor() {
    super('board90');
    this.version(1).stores({
      settings: 'id',
      papers: 'id, subjectId, kind, createdAt',
      attempts: 'id, paperId, subjectId, kind, status, startedAt, submittedAt',
      responses: 'id, attemptId, questionId, chapterId, subjectId, at',
      mastery: 'chapterId, subjectId, nextReview',
      plan: 'date',
      sessions: 'id, date, subjectId, start',
      events: 'id, at, date, kind, subjectId',
    });
    this.version(2).stores({ doubts: 'id, updatedAt, subjectId, chapterId' });
  }
}

export const db = new Board90DB();

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const todayISO = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};

export function defaultSettings(): Settings {
  return {
    id: 'settings',
    studentName: '',
    examDates: { ...examConfig.examDates },
    subjects: ['maths', 'science', 'english', 'sst', 'french'],
    dailyMinutes: { weekday: 180, weekend: 300 },
    mathsLevel: 'standard',
    secondLanguage: 'french',
    parentPin: null,
    theme: 'system',
    internalMarks: 19,
    targetPercent: 90,
    planStart: todayISO(),
    onboarded: false,
  };
}

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('settings');
  if (s) {
    // Profiles saved before a subject existed lack its exam date; fill gaps from the config (user edits win).
    const examDates = { ...examConfig.examDates, ...s.examDates };
    if (Object.keys(examDates).length !== Object.keys(s.examDates ?? {}).length) await db.settings.update('settings', { examDates });
    return { ...defaultSettings(), ...s, examDates };
  }
  const d = defaultSettings();
  await db.settings.put(d);
  return d;
}

export async function logEvent(e: Omit<ActivityEvent, 'id' | 'at' | 'date'>) {
  await db.events.add({ id: uid(), at: Date.now(), date: todayISO(), ...e });
}

const USER_TABLES = ['settings', 'papers', 'attempts', 'responses', 'mastery', 'plan', 'sessions', 'events', 'doubts'] as const;

export async function exportBackup(): Promise<string> {
  const out: Record<string, unknown> = { app: 'board90', version: 1, exportedAt: new Date().toISOString() };
  for (const t of USER_TABLES) out[t] = await db.table(t).toArray();
  return JSON.stringify(out);
}

export async function importBackup(json: string) {
  const data = JSON.parse(json);
  if (data.app !== 'board90') throw new Error('Not a Board90 backup file');
  await db.transaction('rw', USER_TABLES.map((t) => db.table(t)), async () => {
    for (const t of USER_TABLES) {
      // Older backups have no 'doubts' table: keep the device's doubts rather than wiping them.
      if (!Array.isArray(data[t])) continue;
      await db.table(t).clear();
      await db.table(t).bulkPut(data[t]);
    }
  });
}

export async function resetAll() {
  for (const t of USER_TABLES) await db.table(t).clear();
}
