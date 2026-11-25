import { AUTO_TYPES, type MarkPoint, type Question, type Response } from '../data/types';

export const isAuto = (q: Pick<Question, 'type' | 'options' | 'correctOption'>) =>
  AUTO_TYPES.includes(q.type) && !!q.options?.length && q.correctOption !== null && q.correctOption !== undefined;

export function autoMarks(q: Question, selected: number | null | undefined, alt = false): number {
  const correct = alt && q.alternative ? q.alternative.correctOption : q.correctOption;
  return selected !== null && selected !== undefined && selected === correct ? q.marks : 0;
}

/** Sum of ticked marking-scheme points, rounded to 0.5 and capped at the question's marks. */
export function pointsToMarks(points: MarkPoint[], awarded: number[], max: number): number {
  const sum = [...new Set(awarded)].reduce((s, i) => s + (points[i]?.marks ?? 0), 0);
  return Math.min(max, Math.round(sum * 2) / 2);
}

export function schemeFor(q: Question, alt = false): MarkPoint[] {
  if (alt && q.alternative?.markingPoints?.length) return q.alternative.markingPoints;
  return q.markingScheme.points;
}

export function totals(responses: Pick<Response, 'marks' | 'marksAwarded'>[]) {
  const max = responses.reduce((s, r) => s + r.marks, 0);
  const score = responses.reduce((s, r) => s + (r.marksAwarded ?? 0), 0);
  return { score, max, pct: max ? (score / max) * 100 : 0 };
}

export const lostMarks = (r: Pick<Response, 'marks' | 'marksAwarded'>) => Math.max(0, r.marks - (r.marksAwarded ?? 0));
