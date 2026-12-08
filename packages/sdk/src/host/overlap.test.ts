import { describe, expect, it } from 'vitest';
import { findSharedRuns } from './overlap.js';

const source = new Map([
    ['guide', 'Use your shield to deflect its nuts back into the creature, then chase him down.'],
    ['wiki', "The '''Fairy Slingshot''' fires [[Deku Seed]]s at distant targets and eye switches."],
]);

describe('findSharedRuns', () => {
    it('finds a run of six shared words, whatever the case and punctuation', () => {
        const runs = findSharedRuns(
            'Hold up your SHIELD: deflect its nuts back into the scrub.',
            source,
        );
        expect(runs).toEqual([
            { line: 1, words: 'deflect its nuts back into the', sources: ['guide'] },
        ]);
    });

    it('reports a longer run once, as far as it goes', () => {
        const runs = findSharedRuns('x\nuse your shield to deflect its nuts back into it', source);
        expect(runs.map(r => [r.line, r.words])).toEqual([
            [2, 'use your shield to deflect its nuts back into'],
        ]);
    });

    it('reads through wiki markup in a source', () => {
        const runs = findSharedRuns(
            'It fires Deku Seeds at distant targets and eye switches.',
            source,
        );
        expect(runs.map(r => r.sources)).toEqual([['wiki']]);
    });

    it('passes five shared words, and our own wording', () => {
        expect(findSharedRuns('deflect its nuts back into place', source)).toEqual([]);
        expect(findSharedRuns('Bounce the nuts off your shield, then catch it.', source)).toEqual(
            [],
        );
    });

    it('honours a stricter run length', () => {
        expect(findSharedRuns('chase him down now', source, 3).map(r => r.words)).toEqual([
            'chase him down',
        ]);
    });
});
