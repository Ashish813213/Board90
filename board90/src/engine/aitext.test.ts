import { describe, expect, it } from 'vitest';
import { repairLatex, splitDoubtReply } from '../../server/tasks.mjs';

describe('tutor reply parsing', () => {
  it('keeps LaTeX intact and reads the metadata trailer', () => {
    const raw = 'Use $\\frac{a}{b} \\times 2$ and $x \\neq 0$.\n\nBoard tip: show steps.\n<<<META {"subject":"maths","chapterId":"m-quad","followUps":["Why?","How?","Example?","extra"]}>>>';
    const r = splitDoubtReply(raw);
    expect(r.answer).toBe('Use $\\frac{a}{b} \\times 2$ and $x \\neq 0$.\n\nBoard tip: show steps.');
    expect(r.chapterId).toBe('m-quad');
    expect(r.subject).toBe('maths');
    expect(r.followUps).toEqual(['Why?', 'How?', 'Example?']);
  });
  it('survives a missing or broken trailer', () => {
    expect(splitDoubtReply('Just an answer').answer).toBe('Just an answer');
    expect(splitDoubtReply('Ans\n<<<META {broken>>>').followUps).toEqual([]);
    expect(splitDoubtReply('').answer).toMatch(/could not/);
  });
  it('repairs LaTeX mangled by JSON escapes, but leaves real line breaks', () => {
    const mangled = JSON.parse('"$\\frac{1}{2} \\times 3 \\neq \\boxed{x} \\right)$\\nNext line"');
    expect(repairLatex(mangled)).toBe('$\\frac{1}{2} \\times 3 \\neq \\boxed{x} \\right)$\nNext line');
  });
});
