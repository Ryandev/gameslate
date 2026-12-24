import { describe, expect, it } from 'vitest';
import {
    findParaphrases,
    formatParaphrase,
    findSharedRuns,
    findSharedRunsWithin,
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

describe('a word split at a line end', () => {
    const guide = 'Take the lift up and stand at the con¬\ntrols of the great machine, then wait.';
    const ours = 'You stand at the controls of the great machine.';

    it('OVERLAP-04: rejoins a not-sign split in a source', () => {
        const runs = findSharedRuns(ours, new Map([['guide', guide]]));
        expect(runs.map(r => r.words)).toEqual(['stand at the controls of the great machine']);
    });

    it('OVERLAP-04: rejoins a hyphen split in a source, and in the checked text', () => {
        const hyphen = new Map([['guide', guide.replace('¬', '-')]]);
        expect(findSharedRuns(ours, hyphen)).toHaveLength(1);
        const split = 'You stand at the con-\ntrols of the great machine.';
        expect(findSharedRuns(split, new Map([['g', ours]]))).toHaveLength(1);
    });

    it('OVERLAP-04: keeps line numbers where the text has them', () => {
        const runs = findSharedRuns(
            'one\nstand at the con-\ntrols of the great machine',
            new Map([['g', ours]]),
        );
        expect(runs[0]?.line).toBe(2);
    });

    it('OVERLAP-04: --paraphrase rejoins the split too', () => {
        const src = new Map([
            ['b', 'The ancient dragon guarded the golden temple through the long win-\nter.'],
        ]);
        const found = findParaphrases(
            'The ancient dragon guarded the golden temple through winter.',
            src,
        );
        expect(found.map(f => f.shared)).toEqual([
            ['ancient', 'dragon', 'golden', 'guard', 'temple', 'through', 'winter'],
        ]);
    });

    it('OVERLAP-05: both kinds of hyphen in one run match, in a source and in the checked text', () => {
        const plain = 'Hold the controls of a well-known ship at the old dock.';
        const wrapped = 'Hold the con-\ntrols of a well-\nknown ship at the old dock.';
        const expected = ['hold the controls of a well known ship at the old dock'];
        expect(findSharedRuns(plain, new Map([['g', wrapped]])).map(r => r.words)).toEqual(
            expected,
        );
        expect(findSharedRuns(wrapped, new Map([['g', plain]])).map(r => r.words)).toEqual(
            expected,
        );
        expect(findSharedRuns(wrapped, new Map([['g', wrapped]]))).toHaveLength(1);
    });

    it('OVERLAP-06: --paraphrase keeps a sentence whole across a tail alone on its line', () => {
        const src = new Map([
            ['b', 'The ancient dragon guarded the golden temple through win-\nter\nand the cold.'],
        ]);
        const found = findParaphrases(
            'The ancient dragon guarded the golden temple through winter and the cold.',
            src,
        );
        expect(found).toHaveLength(1);
        expect(found[0]?.shared).toContain('cold');
    });

    it('OVERLAP-06: --paraphrase keeps a word split over three lines in one sentence', () => {
        const src = new Map([
            [
                'b',
                'The ancient dragon guarded the golden temple through the long win-\nt-\ner and the cold.',
            ],
        ]);
        const found = findParaphrases(
            'The ancient dragon guarded the golden temple through winter and the cold.',
            src,
        );
        expect(found.map(f => f.shared)).toEqual([
            ['ancient', 'cold', 'dragon', 'golden', 'guard', 'temple', 'through', 'winter'],
        ]);
    });

    it('OVERLAP-06: --paraphrase counts a line from where the sentence starts', () => {
        const src = new Map([
            ['b', 'The ancient dragon guarded the golden temple through winter.'],
        ]);
        const found = findParaphrases(
            'Intro.\nA wi-\nde sky.\nThe ancient dragon guarded the golden temple through winter.',
            src,
        );
        expect(found.map(f => f.line)).toEqual([4]);
    });

    it('OVERLAP-06: --paraphrase counts a line after a word split over three lines', () => {
        const src = new Map([
            ['b', 'The ancient dragon guarded the golden temple through winter.'],
        ]);
        const found = findParaphrases(
            'A wi-\nn-\nter sky.\nThe ancient dragon guarded the golden temple through winter.',
            src,
        );
        expect(found.map(f => f.line)).toEqual([4]);
    });

    it('OVERLAP-07: --paraphrase reads a wrapped compound as kept too', () => {
        const src = new Map([
            ['b', 'The ancient dragon guarded the golden well-\nknown temple gate.'],
        ]);
        const found = findParaphrases(
            'The ancient dragon guarded a well-known golden temple gate.',
            src,
        );
        expect(found.map(f => f.shared)).toEqual([
            ['ancient', 'dragon', 'gate', 'golden', 'guard', 'known', 'temple', 'well'],
        ]);
    });

    it('OVERLAP-05: leaves a mid-line hyphen and a hyphen before a capital alone', () => {
        const compound = new Map([['g', 'Take the well-known road to the old castle gate today.']]);
        expect(findSharedRuns('Take the well known road to the old castle', compound)).toHaveLength(
            1,
        );
        const dash = new Map([
            ['g', 'Take the lift up and stand at the con-\nTrols of the great machine.'],
        ]);
        expect(findSharedRuns(ours, dash)).toEqual([]);
    });

    it('OVERLAP-05: a wrapped compound is read both ways, in a source and in the checked text', () => {
        const road = 'Take the well-known road to the old castle.';
        const wrapped = 'Take the well-\nknown road to the old castle.';
        expect(findSharedRuns(road, new Map([['g', wrapped]]))).toHaveLength(1);
        expect(findSharedRuns(wrapped, new Map([['g', road]]))).toHaveLength(1);
        expect(findSharedRuns(wrapped, new Map([['g', wrapped]]))).toHaveLength(1);
        const joined = 'Take the wellknown road to the old castle.';
        expect(findSharedRuns(wrapped, new Map([['g', joined]]))).toHaveLength(1);
    });

    it('OVERLAP-05: a word split over three lines rejoins whole', () => {
        const src = new Map([
            ['g', 'Take the lift up and stand at the con-\ntrol-\nlers of the great machine.'],
        ]);
        const runs = findSharedRuns('You stand at the controllers of the great machine.', src);
        expect(runs.map(r => r.words)).toEqual(['stand at the controllers of the great machine']);
    });

    it(
        'OVERLAP-05: a run through 40 wrapped splits, wrapped as in its source, is found at once',
        {
            timeout: 60_000, // a hang guard, not a budget: it takes well under a second
        },
        () => {
            const wrapped = Array.from({ length: 40 }, () => 'a-\nb').join(' ');
            const runs = findSharedRuns(wrapped, new Map([['s', wrapped]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.words.split(' ')).toHaveLength(80);
        },
    );

    it(
        'OVERLAP-05: 40 words of three wrapped hyphens each are found at once too',
        {
            timeout: 60_000, // a hang guard, not a budget
        },
        () => {
            const wrapped = Array.from({ length: 40 }, () => 'a-\nb-\nc-\nd').join(' ');
            const runs = findSharedRuns(wrapped, new Map([['s', wrapped]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.words.split(' ')).toHaveLength(160);
        },
    );

    it('OVERLAP-08: a line ending in U+2010 or U+2011 reads joined and kept, like a hyphen', () => {
        for (const mark of ['‐', '‑']) {
            const wrapped = `Take the well${mark}\nknown road to the old castle.`;
            const joined = 'Take the wellknown road to the old castle.';
            const kept = 'Take the well known road to the old castle.';
            expect(findSharedRuns(wrapped, new Map([['g', joined]]))).toHaveLength(1);
            expect(findSharedRuns(wrapped, new Map([['g', kept]]))).toHaveLength(1);
            expect(findSharedRuns(joined, new Map([['g', wrapped]]))).toHaveLength(1);
        }
    });

    it('OVERLAP-08: --paraphrase reads U+2010 and U+2011 at a line end joined, and kept', () => {
        /* four content words reach the minimum only as "wellknown", "old", "grey", "dragon" */
        const joined = new Map([['g', 'A wellknown old grey dragon.']]);
        const kept = new Map([['g', 'A well-known old dragon.']]);
        for (const mark of ['‐', '‑']) {
            expect(findParaphrases(`A well${mark}\nknown old grey dragon.`, joined)).toHaveLength(
                1,
            );
            expect(findParaphrases(`A well${mark}\nknown old dragon.`, kept)).toHaveLength(1);
        }
    });

    it('OVERLAP-09: a search past its step bound throws', () => {
        const wrapped = Array.from({ length: 200 }, () => 'a-\nb').join(' ');
        expect(() => findSharedRunsWithin(wrapped, new Map([['s', wrapped]]), 10)).toThrow(
            /passed 10 states: not linear/,
        );
    });

    it.each([5, 6])(
        'OVERLAP-10: a word wrapped over %i line-end hyphens, repeated 20 times, is found without throwing',
        { timeout: 120_000 }, // a hang guard, not a budget
        hyphens => {
            const letters = 'abcdefg'.slice(0, hyphens + 1).split('');
            const word = letters.join('-\n');
            const wrapped = Array.from({ length: 20 }, () => word).join(' ');
            const runs = findSharedRuns(`Intro words here. ${wrapped}`, new Map([['s', wrapped]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.sources).toEqual(['s']);
            expect(runs[0]?.words.split(' ')).toHaveLength(20 * (hyphens + 1));
        },
    );

    /* the search also memoises a state past the last word, so the bound must count it */
    it.each([4, 5, 6].flatMap(h => [1, 3, 6, 20].map(f => [h, f] as const)))(
        'OVERLAP-10: a text ending in a word of %i line-end hyphens after %i filler words does not false-throw',
        { timeout: 120_000 }, // a hang guard, not a budget
        (hyphens, filler) => {
            const word = 'abcdefg'
                .slice(0, hyphens + 1)
                .split('')
                .join('-\n');
            const text = [...Array.from({ length: filler }, (_, i) => `w${i}`), word].join(' ');
            const runs = findSharedRuns(text, new Map([['s', text]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.words.split(' ')).toHaveLength(filler + hyphens + 1);
        },
    );

    it('OVERLAP-10: a run of 1,000 split words is found within the step bound', () => {
        const wrapped = Array.from({ length: 1000 }, () => 'a-\nb').join(' ');
        const runs = findSharedRuns(wrapped, new Map([['s', wrapped]]));
        expect(runs[0]?.words.split(' ')).toHaveLength(2000);
    });

    it.each([4000, 10000])(
        'OVERLAP-11: a verbatim copy of %i words is one run, not a stack overflow',
        count => {
            const text = Array.from({ length: count }, (_, i) => `w${i}`).join(' ');
            const runs = findSharedRuns(text, new Map([['s', text]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.words.split(' ')).toHaveLength(count);
        },
    );

    it.each([4000, 10000])(
        'OVERLAP-11: a copy of %i words each split over a line end is one run',
        count => {
            const words = Array.from({ length: count }, (_, i) => `w${i}`);
            const wrapped = words.map(w => `${w}-\nx`).join(' ');
            const runs = findSharedRuns(wrapped, new Map([['s', wrapped]]));
            expect(runs).toHaveLength(1);
            expect(runs[0]?.words.split(' ')).toHaveLength(count * 2);
        },
    );

    it('OVERLAP-05: a word of up to 6 wrapped hyphens reads each one on its own', () => {
        const src = new Map([['g', 'Take the old a-\nb-\nc-\nd-\ne-\nf-\ng and then it.']]);
        expect(findSharedRuns('Take the old ab c de f g and then it.', src)).toHaveLength(1);
    });

    it('OVERLAP-05: past 6 wrapped hyphens a word reads all joined or all kept, not each its own', () => {
        const src = new Map([['g', 'Take the old a-\nb-\nc-\nd-\ne-\nf-\ng-\nh and then it.']]);
        expect(findSharedRuns('Take the old abcdefgh and then it.', src)).toHaveLength(1);
        expect(findSharedRuns('Take the old a b c d e f g h and then it.', src)).toHaveLength(1);
        expect(findSharedRuns('Take the old ab c de fg h and then it.', src)).toEqual([]);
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
