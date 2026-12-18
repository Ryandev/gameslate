import { ASK_WANT_MAX_CHARS, ASK_WANTS_MAX, PluginAskSchema } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { askOf } from './staged-build.js';

describe('askOf', () => {
    it('UPDATES-14: an ask past the record’s bounds is still recorded, its rest counted, never dropped', () => {
        const labels = Array.from({ length: ASK_WANTS_MAX + 50 }, (_, i) => `Reads game ${i}`);
        labels[0] = 'x'.repeat(ASK_WANT_MAX_CHARS + 10);
        const ask = askOf('demo', 'N'.repeat(300), labels);
        expect(PluginAskSchema.safeParse(ask).success).toBe(true);
        expect(ask.wants).toHaveLength(ASK_WANTS_MAX);
        expect(ask.wants.at(-1)).toBe('and 51 more');
        expect(ask.wants[0]).toMatch(/^x+…$/);
        expect(ask.wants[1]).toBe('Reads game 1');
    });

    it('UPDATES-14: an ask within the bounds is kept as it is', () => {
        expect(askOf('demo', 'Demo', ['Reads game.exe'])).toEqual({
            id: 'demo',
            name: 'Demo',
            wants: ['Reads game.exe'],
        });
    });
});
