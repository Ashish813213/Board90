import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { _sha256js } from './platform';

describe('sha256 fallback (plain-http LAN)', () => {
  it('matches Node crypto', () => {
    for (const s of ['', 'abc', '1234', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(200), 'पासवर्ड']) {
      expect(_sha256js(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
});
