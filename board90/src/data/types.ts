export type SubjectId = 'maths' | 'science' | 'sst' | 'english' | string;

export type QType =
  | 'mcq' | 'assertion_reason' | 'vsa' | 'sa' | 'la' | 'case' | 'map'
  | 'passage' | 'grammar' | 'writing' | 'extract';

export const AUTO_TYPES: QType[] = ['mcq', 'assertion_reason'];

export const TYPE_LABEL: Record<QType, string> = {
  mcq: 'MCQ', assertion_reason: 'Assertion-Reason', vsa: 'Very short', sa: 'Short answer', la: 'Long answer',
  case: 'Case study', map: 'Map', passage: 'Reading passage', grammar: 'Grammar', writing: 'Writing', extract: 'Extract',
};

export interface Unit { name: string; marks: number }
export interface Subject { id: SubjectId; name: string; code: string; blueprintId: string; internal: number; units: Unit[] }
export interface Chapter {
  id: string; subjectId: SubjectId; unit: string; number: number; title: string;
  weightage: number; inSyllabus: boolean; note?: string;
}
export interface MarkPoint { text: string; marks: number }
export interface Alternative { stem: string; options: string[]; correctOption: number | null; modelAnswer: string; markingPoints: MarkPoint[] }
export interface Question {
  id: string; subjectId: SubjectId; chapterId: string | null; inSyllabus: boolean; topic: string;
  source: { kind: 'pyq' | 'sqp' | 'predicted' | 'custom'; year?: number; session?: string; number?: number; part?: string; section?: string };
  type: QType; marks: number; difficulty: 1 | 2 | 3; competency: boolean;
  stem: string; options: string[] | null; correctOption: number | null; figure: string | null;
  modelAnswer: string; markingScheme: { points: MarkPoint[] }; commonMistakes: string[];
  alternative: Alternative | null;
  // derived at load time
  repeatCount?: number; lastAskedYear?: number;
}
export type NoteKind = 'concept' | 'formula' | 'diagram' | 'mistakes' | 'pyq_hotlist' | 'last_night';
export interface Note { chapterId: string; subjectId: SubjectId; sections: { kind: NoteKind; title: string; body: string }[] }

export interface BlueprintSlot { types: QType[]; marks: number; count: number; note?: string; chapters?: string[]; distinct?: boolean }
export interface Blueprint {
  id: string; title: string; durationMin: number; totalMarks: number;
  sections: { label: string; title: string; guideMin: number; slots: BlueprintSlot[] }[];
}

export type PaperKind = 'pyq' | 'mock' | 'predicted' | 'chapter' | 'mixed';
export interface Paper {
  id: string; subjectId: SubjectId; kind: PaperKind; title: string; durationMin: number; createdAt: number;
  sections: { label: string; title: string; guideMin?: number; questionIds: string[] }[];
  rationale?: Record<string, string>; seed?: number;
}

export type MistakeTag = 'concept' | 'calculation' | 'silly' | 'incomplete_steps' | 'presentation' | 'time' | 'not_attempted' | 'misread';
export const MISTAKE_TAGS: { id: MistakeTag; label: string }[] = [
  { id: 'concept', label: 'Concept gap' },
  { id: 'calculation', label: 'Calculation' },
  { id: 'silly', label: 'Silly mistake' },
  { id: 'incomplete_steps', label: 'Missing steps' },
  { id: 'presentation', label: 'Presentation' },
  { id: 'time', label: 'Ran out of time' },
  { id: 'not_attempted', label: 'Not attempted' },
  { id: 'misread', label: 'Misread question' },
];

export type AttemptStatus = 'in_progress' | 'awaiting_marking' | 'marked';
export interface Attempt {
  id: string; paperId: string; subjectId: SubjectId; kind: PaperKind; title: string;
  startedAt: number; submittedAt?: number; markedAt?: number; markedBy?: 'self' | 'parent' | 'ai';
  timePerQuestion: Record<string, number>; status: AttemptStatus;
  score?: number; maxScore?: number;
}
export interface Response {
  id: string; attemptId: string; questionId: string; chapterId: string | null; subjectId: SubjectId;
  type: QType; marks: number;
  selectedOption?: number | null; typedAnswer?: string; usedAlternative?: boolean;
  awardedPoints: number[]; marksAwarded: number | null; mistakeTags: MistakeTag[]; flagged: boolean;
  aiFeedback?: string; markedDone?: boolean; answerImages?: string[]; at: number;
}
export interface Mastery { chapterId: string; subjectId: SubjectId; score: number; attempts: number; lastSeen: number; nextReview: number; box: number }

export type TaskKind = 'learn' | 'practice' | 'revise' | 'test' | 'mock' | 'review_mistakes' | 'buffer';
export interface Task { id: string; kind: TaskKind; subjectId: SubjectId; refId: string; title: string; estMin: number; done: boolean; doneAt?: number }
export interface PlanDay { date: string; phase: string; tasks: Task[] }

export interface StudySession { id: string; date: string; start: number; end: number; minutes: number; subjectId: SubjectId; chapterId?: string; activity: string }
export interface ActivityEvent { id: string; at: number; date: string; kind: string; subjectId?: SubjectId; refId?: string; detail?: string; minutes?: number }

export interface Settings {
  id: 'settings';
  studentName: string;
  examDates: Record<string, string>;
  subjects: SubjectId[];
  dailyMinutes: { weekday: number; weekend: number };
  mathsLevel: 'standard' | 'basic';
  secondLanguage: 'hindi' | 'sanskrit' | 'french' | 'none';
  parentPin: string | null;
  theme: 'system' | 'light' | 'dark';
  internalMarks: number;
  targetPercent: number;
  planStart: string;
  onboarded: boolean;
  /** Subjects the app has already switched on automatically once (so removing them later sticks). */
  autoAdded?: string[];
}

export type DoubtMode = 'full' | 'hint';
export interface DoubtMessage {
  id: string; role: 'user' | 'assistant'; text: string; at: number;
  images?: string[]; viaVoice?: boolean; mode?: DoubtMode;
  chapterId?: string | null; followUps?: string[]; error?: string;
}
export interface DoubtThread {
  id: string; title: string; subjectId: SubjectId | null; chapterId: string | null;
  createdAt: number; updatedAt: number; context?: string; messages: DoubtMessage[];
  /** true while the tutor is answering (survives navigation) */
  pending?: boolean;
}
