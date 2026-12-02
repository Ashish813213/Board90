import { describe, expect, it } from 'vitest';
import { questions } from '../data/content';
import { similarQuestions, tokens } from './similar';

describe('similar board questions for a doubt', () => {
  it('drops stop words and maths', () => {
    expect(tokens('Why is the angle in a semicircle $90^\circ$? kaise likhe')).toEqual(['angle', 'semicircle', 'likhe']);
  });
  it('finds same-chapter questions sharing keywords', () => {
    const out = similarQuestions('tangent drawn from an external point to a circle', questions, 'm-circ', 3);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((q) => q.chapterId === 'm-circ' && q.inSyllabus)).toBe(true);
    expect(out[0].stem.toLowerCase()).toContain('tangent');
  });
  it('falls back to most-asked questions in the chapter when no words overlap', () => {
    expect(similarQuestions('zzzz qqqq', questions, 'm-ap', 2)).toHaveLength(2);
    expect(similarQuestions('zzzz qqqq', questions, null, 2)).toHaveLength(0);
  });
});
