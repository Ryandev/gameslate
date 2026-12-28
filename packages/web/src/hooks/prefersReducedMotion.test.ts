import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion } from './prefersReducedMotion.js';

describe('prefersReducedMotion', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-338: reads the device setting', () => {
        const asked: string[] = [];
        vi.stubGlobal('matchMedia', (query: string) => {
            asked.push(query);
            return { matches: true };
        });
        expect(prefersReducedMotion()).toBe(true);
        expect(asked).toEqual(['(prefers-reduced-motion: reduce)']);
    });

    it('MAP-338: a device that does not ask for less motion has it', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        expect(prefersReducedMotion()).toBe(false);
    });

    it('MAP-338: with no way to ask, no preference is stated', () => {
        vi.stubGlobal('matchMedia', undefined);
        expect(prefersReducedMotion()).toBe(false);
    });
});
