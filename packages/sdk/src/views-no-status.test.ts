import { describe, expect, it } from 'vitest';
import { TimelineViewSchema } from './views.js';

describe('MISSIONS-77: a timeline entry may leave out its status', () => {
    const parse = (entry: Record<string, unknown>) =>
        TimelineViewSchema.safeParse({ id: 't', title: 'T', entries: [entry] });

    it('keeps an entry with none, and none is not invented', () => {
        const parsed = parse({ id: 'a', title: 'Lost to fire', when: '0, 3' });
        expect(parsed.success).toBe(true);
        expect(parsed.success && 'status' in (parsed.data.entries[0] ?? {})).toBe(false);
    });

    it('still keeps a status, and refuses one it does not know', () => {
        const entry = { id: 'a', title: 'A', when: 'w' };
        expect(parse({ ...entry, status: 'now' }).success).toBe(true);
        expect(parse({ ...entry, status: 'gone' }).success).toBe(false);
    });
});
