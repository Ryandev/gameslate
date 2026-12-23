import { describe, expect, it } from 'vitest';
import {
    findParaphrases,
    formatParaphrase,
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

describe('findParaphrases', () => {
    const booklet = new Map([
        [
            'booklet.txt',
            'Long ago, a dark wizard stole the golden relic from the sleeping kingdom. The hero sailed across the stormy ocean.',
        ],
    ]);

    it('OVERLAP-01: lists a sentence that follows a source sentence with its words swapped', () => {
        const found = findParaphrases(
            "A wizard of darkness stole the sleeping kingdom's golden relic, long ago.\nThe stormy ocean was sailed by the hero.",
            booklet,
        );
        expect(found.map(c => [c.line, c.source, c.sourceSentence.slice(0, 8)])).toEqual([
            [1, 'booklet.txt', 'Long ago'],
            [2, 'booklet.txt', 'The hero'],
        ]);
        expect(found[0]?.shared).toEqual([
            'ago',
            'golden',
            'kingdom',
            'long',
            'relic',
            'sleep',
            'stole',
            'wizard',
        ]);
        expect(found[0]?.share).toBeGreaterThanOrEqual(0.6);
        /* no 6-word run: the 6-word check sees nothing */
        expect(
            findSharedRuns(
                "A wizard of darkness stole the sleeping kingdom's golden relic, long ago.",
                booklet,
            ),
        ).toEqual([]);
    });

    it("OVERLAP-01: reads a code file's strings, each its own, with the line they start on", () => {
        const code = "const a = 1;\nconst b = 'The hero sailed over the stormy ocean.';";
        expect(findParaphrases(code, booklet, true).map(c => c.line)).toEqual([2]);
    });

    it('OVERLAP-02: passes an unrelated sentence on the same topic', () => {
        expect(
            findParaphrases(
                'Reaching the island needs the wind song, so learn it from the sage first. A relic hides there.',
                booklet,
            ),
        ).toEqual([]);
    });

    it('OVERLAP-02: passes a sentence sharing under 4 content words, however short', () => {
        expect(findParaphrases('The hero sailed.', booklet)).toEqual([]);
    });

    it('OVERLAP-03: prints the file and line, the source sentence and the shared words', () => {
        const lines = findParaphrases('The hero sailed over the stormy ocean.', booklet).map(c =>
            formatParaphrase('master.md', c).split('\n'),
        );
        expect(lines).toEqual([
            [
                'master.md:1: "The hero sailed over the stormy ocean."',
                '    follows booklet.txt: "The hero sailed across the stormy ocean."',
                '    shared 4 (100%): hero ocean sail stormy',
            ],
        ]);
    });
});

describe('a word split across a line end', () => {
    /* OCR'd guides break a word with ¬ or a hyphen at the end of a line (#240) */
    const guide = (join: string) =>
        new Map([
            [
                'guide.txt',
                `Standing at the con${join}\ntrols of the airship you steer toward the distant island.`,
            ],
        ]);
    const copied = 'He stands at the controls of the airship you steer toward the island.';

    it.each(['¬', '-', '\u00AD'])(
        'OVERLAP-04: rejoins a word split by %j before comparing',
        join => {
            const runs = findSharedRuns(copied, guide(join));
            expect(runs.map(r => r.words)).toEqual([
                'at the controls of the airship you steer toward the',
            ]);
        },
    );

    it('OVERLAP-04: a compound that breaks at its own hyphen is still found', () => {
        /* a plain hyphen at a line end is a split word or a compound's own: compare both readings */
        const source = new Map([
            [
                'guide.txt',
                [
                    'use the well-',
                    'known path past the north-',
                    'east tower to reach the old gate before nightfall',
                ].join('\n'),
            ],
        ]);
        const copy =
            'use the well-known path past the north-east tower to reach the old gate before nightfall';
        expect(findSharedRuns(copy, source).map(r => r.words)).toEqual([
            'use the well known path past the north east tower to reach the old gate before nightfall',
        ]);
        /* ¬ and the soft hyphen are never part of a word, so they only join */
        const joined = new Map([
            [
                'g',
                'use the well\u00AD\nknown path past the north¬\neast tower to reach the old gate before nightfall',
            ],
        ]);
        expect(findSharedRuns(copy, joined).map(r => r.words)).toEqual([
            'tower to reach the old gate before nightfall',
        ]);
    });

    it('OVERLAP-04: rejoins a split word in a source for --paraphrase too', () => {
        const found = findParaphrases(
            'The controls of the airship steer toward the distant island, standing at them.',
            guide('¬'),
        );
        expect(found).toHaveLength(1);
        expect(found[0]?.shared).toContain('control');
    });

    it('OVERLAP-04: keeps the line a run starts on, and leaves a dash that is not at a line end', () => {
        const runs = findSharedRuns(
            'x\nat the con-\ntrols of the airship you steer toward',
            new Map([['g', 'at the controls of the airship you steer toward']]),
        );
        expect(runs.map(r => r.line)).toEqual([2]);
        expect(
            findSharedRuns(
                'well - known is not split',
                new Map([['g', 'wellknown is not split']]),
                4,
            ),
        ).toEqual([]);
    });
});
