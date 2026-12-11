// Static study content bundled at build time from /content.
import type { Blueprint, Chapter, Note, Question, Subject } from './types';

type SyllabusFile = { subject: Subject; chapters: Chapter[] };
type QuestionFile = { subjectId: string; year: number; title: string; kind?: 'sqp'; session?: string; officialScheme?: string; questions: Question[] };

const syllabusFiles = import.meta.glob<SyllabusFile>('../../content/syllabus/*.json', { eager: true, import: 'default' });
const blueprintFiles = import.meta.glob<Blueprint>('../../content/blueprints/*.json', { eager: true, import: 'default' });
const questionFiles = import.meta.glob<QuestionFile>('../../content/questions/*/*.json', { eager: true, import: 'default' });
const noteFiles = import.meta.glob<Note>('../../content/notes/*/*.json', { eager: true, import: 'default' });
import config from '../../content/config.json';

export const SUBJECT_ORDER = ['maths', 'science', 'english', 'sst', 'french'];

export const subjects: Subject[] = Object.values(syllabusFiles)
  .map((f) => f.subject)
  .sort((a, b) => SUBJECT_ORDER.indexOf(a.id) - SUBJECT_ORDER.indexOf(b.id));

export const chapters: Chapter[] = Object.values(syllabusFiles).flatMap((f) => f.chapters);
export const chapterById = new Map(chapters.map((c) => [c.id, c]));
export const subjectById = new Map(subjects.map((s) => [s.id, s]));
export const blueprints = new Map(Object.values(blueprintFiles).map((b) => [b.id, b]));

/** Normalise loose stems (e.g. repeated wording) for repeat detection. */
const fingerprint = (s: string) => s.toLowerCase().replace(/\$[^$]*\$/g, ' m ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

export const paperFiles = Object.values(questionFiles).sort((a, b) => b.year - a.year || (a.kind === 'sqp' ? -1 : 1));
/** Key used in paper ids: board year, or "sqp2026_27" for an official sample paper. */
export const fileKey = (f: QuestionFile) => (f.kind === 'sqp' ? `sqp${(f.session ?? '').replace(/-/g, '_')}` : String(f.year));

export const questions: Question[] = (() => {
  const all = paperFiles.flatMap((f) => f.questions.map((q) => ({ ...q, options: q.options && q.options.length ? q.options : null })));
  const byFp = new Map<string, Question[]>();
  for (const q of all) {
    const fp = fingerprint(q.stem);
    if (fp.length < 25) continue;
    (byFp.get(fp) ?? byFp.set(fp, []).get(fp)!).push(q);
  }
  for (const group of byFp.values()) for (const q of group) q.repeatCount = new Set(group.map((g) => g.source.year ?? g.source.session)).size;
  // last time each chapter was asked
  const lastByChapter = new Map<string, number>();
  for (const q of all) if (q.chapterId && q.source.year) lastByChapter.set(q.chapterId, Math.max(lastByChapter.get(q.chapterId) ?? 0, q.source.year));
  for (const q of all) { q.repeatCount ??= 1; q.lastAskedYear = q.chapterId ? lastByChapter.get(q.chapterId) : undefined; }
  return all;
})();
export const questionById = new Map(questions.map((q) => [q.id, q]));

export const notes = new Map(Object.values(noteFiles).map((n) => [n.chapterId, n]));

export const examConfig = config as { examDates: Record<string, string>; source: string };

export function chaptersOf(subjectId: string, includeProject = false) {
  return chapters.filter((c) => c.subjectId === subjectId && (includeProject || c.weightage > 0)).sort((a, b) =>
    a.unit === b.unit ? a.number - b.number : 0);
}
export function questionsOf(subjectId: string) {
  return questions.filter((q) => q.subjectId === subjectId);
}
export const contentStats = () => ({
  questions: questions.length,
  inSyllabus: questions.filter((q) => q.inSyllabus).length,
  papers: paperFiles.length,
  notes: notes.size,
});
