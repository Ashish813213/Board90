import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { chapters, subjects } from '../data/content';
import { overall, projectSubject } from '../engine/projection';
import type { Attempt, Mastery } from '../data/types';
import { useApp } from './store';

export function useMasteryRows() {
  return useLiveQuery(() => db.mastery.toArray(), [], [] as Mastery[]);
}

export function useMastery() {
  const rows = useMasteryRows();
  return useMemo(() => new Map(rows.map((m) => [m.chapterId, m.score])), [rows]);
}

export function useAttempts() {
  return useLiveQuery(() => db.attempts.orderBy('startedAt').toArray(), [], [] as Attempt[]);
}

export const isFullPaper = (a: Attempt) => a.kind === 'mock' || a.kind === 'predicted' || a.kind === 'pyq';

export function useProjections() {
  const { settings } = useApp();
  const mastery = useMastery();
  const attempts = useAttempts();
  return useMemo(() => {
    const subs = subjects.filter((s) => settings.subjects.includes(s.id));
    const list = subs.map((s) => {
      const mocks = attempts
        .filter((a) => a.subjectId === s.id && isFullPaper(a) && a.status === 'marked' && a.maxScore && a.maxScore >= 60)
        .sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0))
        .map((a) => ((a.score ?? 0) / (a.maxScore ?? 1)) * 100);
      return projectSubject(s, chapters, mastery, mocks, settings.internalMarks);
    });
    return { list, overall: overall(list) };
  }, [settings.subjects, settings.internalMarks, mastery, attempts]);
}
