import { describe, expect, it } from 'vitest';
import {
    findSharedRuns,
    isCodeFile,
    MIN_SOURCE_SITES,
    sourceSite,
    sourceSites,
} from './overlap.js';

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

describe('findSharedRuns in code', () => {
    const notes = new Map([
        ['wiki-songs.txt', 'The notes are up down left right up down in order.'],
    ]);

    it('reads a string literal, escapes and all, and names its line', () => {
        const code =
            "export const a = 1;\nconst hint = 'Play up down left right up down to\\'s end';";
        expect(findSharedRuns(code, notes, 6, true)).toEqual([
            { line: 2, words: 'up down left right up down', sources: ['wiki-songs.txt'] },
        ]);
    });

    it("doesn't join separate strings into a run, as plain text would", () => {
        const code = "const beats = ['up', 'down', 'left', 'right', 'up', 'down'];";
        expect(findSharedRuns(code, notes, 6, true)).toEqual([]);
        expect(findSharedRuns(code, notes, 6)).toHaveLength(1);
    });

    it('treats scripts and JSON as code, and text as prose', () => {
        expect(['a.ts', 'a.tsx', 'a.mjs', 'hints.json'].map(isCodeFile)).toEqual([
            true,
            true,
            true,
            true,
        ]);
        expect(['master.md', 'notes.txt'].map(isCodeFile)).toEqual([false, false]);
    });
});

describe('sourceSites', () => {
    it('names a source by its folder, else by its name up to the first dash', () => {
        expect(sourceSite('zeldadungeon/chapter-1.txt')).toBe('zeldadungeon');
        expect(sourceSite('fandom-bomb-bag.txt')).toBe('fandom');
        expect(sourceSite('Fandom-Bow.txt')).toBe('fandom');
        expect(sourceSite('gamefaqs.txt')).toBe('gamefaqs');
    });

    it("counts one wiki's many pages as one site", () => {
        expect(
            sourceSites(['fandom-a.txt', 'fandom-b.txt', 'strategywiki/x.html', 'ign-y.txt']),
        ).toEqual(['fandom', 'ign', 'strategywiki']);
        expect(sourceSites(['fandom-a.txt', 'fandom-b.txt'])).toHaveLength(1);
        expect(MIN_SOURCE_SITES).toBe(3);
    });
});
