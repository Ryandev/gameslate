import { describe, expect, it } from 'vitest';
import { scopeAt } from '../testing/spoilers.js';
import { stepHowKey, stepHowOpen } from './step-how.js';

describe("SPOILERS-81: one function says whether a step's directions are drawn", () => {
    const next = { id: 'sling', next: true };
    const later = { id: 'gohma', next: false };

    it('SPOILERS-77: at the middle level the next step waits for Show how', () => {
        expect(stepHowOpen(scopeAt('left'), next, false)).toBe(false);
    });

    it("SPOILERS-78: Show how is remembered under the step's own key, for that step only", () => {
        const scope = scopeAt('left', { reveals: [stepHowKey('sling')] });
        expect(stepHowKey('sling')).toBe('how:sling');
        expect(stepHowOpen(scope, next, false)).toBe(true);
        expect(stepHowOpen(scope, { id: 'other', next: true }, false)).toBe(false);
    });

    it('SPOILERS-80: the first level opens on Hint alone, a Show how key means nothing there', () => {
        expect(stepHowOpen(scopeAt('found'), next, false)).toBe(false);
        expect(stepHowOpen(scopeAt('found'), next, true)).toBe(true);
        expect(stepHowOpen(scopeAt('found', { reveals: ['how:sling'] }), next, false)).toBe(false);
    });

    it('SPOILERS-80: Everything shows them at once', () => {
        expect(stepHowOpen(scopeAt('all'), next, false)).toBe(true);
    });

    it('SPOILERS-81: a step that is not next opens with the tap on its row', () => {
        for (const level of ['found', 'left', 'all'] as const)
            expect(stepHowOpen(scopeAt(level), later, false)).toBe(true);
    });
});
