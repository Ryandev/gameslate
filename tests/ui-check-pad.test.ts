import { describe, expect, it } from 'vitest';
import {
    PAD_DEMO_GAMES,
    padMissed,
    padPageProblems,
    padSeenNote,
    padUnseen,
} from '../tools/ui-check-pad.mjs';

const box = (x: number, y: number, w = 100, h = 60) => ({ x, y, w, h });
const base = {
    drawing: box(200, 100, 300, 300),
    labels: [box(0, 100, 150, 88)],
    rows: [],
    taps: [box(300, 200, 50, 50)],
    labelBoxes: [{ key: 'A', box: box(0, 100, 150, 88) }],
    lines: [
        {
            key: 'A',
            points: [
                [300, 200],
                [200, 200],
                [152, 150],
            ],
        },
    ],
    text: [14, 15],
    faded: { fg: 'rgb(167, 164, 152)', bg: 'rgb(31, 32, 28)' },
};

describe('PADREF-31: padUnseen (a pad-bearing pack that drew none fails the run)', () => {
    it('names a wanted game never seen, and excuses a run over some games', () => {
        expect(padUnseen(undefined, new Set(['a']), ['a', 'b'])).toEqual([
            'ui-check-pad never saw a pad in b, whose pack names one',
        ]);
        expect(padUnseen('a', new Set(), ['a'])).toEqual([]);
        expect(padUnseen(undefined, new Set(), [])).toEqual([]);
    });
});

describe('PADREF-64: a line must show where it crosses the dark pad', () => {
    const body = 'rgb(39, 40, 34)';
    const ink = { line: 'rgb(26, 23, 18)', body };

    it('names a dark line on the dark pad with no halo, passes it with a light one', () => {
        const bare = { ...base, lineInk: { ...ink, halo: 'rgba(0, 0, 0, 0)' } };
        expect(padPageProblems(bare).join('|')).toContain('vanishes');
        const lit = { ...base, lineInk: { ...ink, halo: 'rgb(240, 240, 240)' } };
        expect(padPageProblems(lit)).toEqual([]);
    });

    it('passes a gold line on the dark card without a halo', () => {
        const gold = {
            ...base,
            lineInk: { line: 'rgb(200, 162, 74)', halo: 'rgba(0, 0, 0, 0)', body },
        };
        expect(padPageProblems(gold)).toEqual([]);
    });
});

describe('PADREF-49: text on a pale page', () => {
    const dark = 'rgb(236, 235, 228)';
    const pale = ['rgb(182, 187, 234)', 'rgb(160, 138, 88)'];
    const inks = (fg: string) => ({ inks: [{ what: 'pad-label-name', fg, bg: pale }] });

    it('names light text on a gradient page, by its worst stop', () => {
        expect(padPageProblems({ ...base, ...inks(dark) }).join('|')).toContain(
            'pad-label-name text is',
        );
    });

    it('passes the page ink on it', () => {
        expect(padPageProblems({ ...base, ...inks('rgb(26, 23, 18)') })).toEqual([]);
    });
});

describe('PADREF-31: padPageProblems (the drawn page check)', () => {
    it('names a line through a button and a lit label under 4.5:1, and lines along each other', () => {
        const through = { ...base, buttons: [{ key: 'B', box: box(240, 190, 20, 20) }] };
        expect(padPageProblems(through).join('|')).toContain('line A crosses button B');
        const own = { ...base, buttons: [{ key: 'A', box: box(290, 190, 20, 20) }] };
        expect(padPageProblems(own)).toEqual([]);
        const lit = { fg: 'rgb(60, 60, 55)', bg: 'rgb(31, 32, 28)' };
        expect(padPageProblems({ ...base, lit }).join('|')).toContain('lit text');
        const along = {
            ...base,
            lines: [
                ...base.lines,
                {
                    key: 'C',
                    points: [
                        [250, 200],
                        [320, 200],
                    ],
                },
            ],
        };
        expect(padPageProblems(along).join('|')).toContain('lines A and C cross');
    });

    it('PADREF-04: a clean pad has no problem', () => {
        expect(padPageProblems(base)).toEqual([]);
    });

    it('PADREF-04: names two lines that cross, text over the drawing and a line over a label', () => {
        const crossing = {
            ...base,
            lines: [
                ...base.lines,
                {
                    key: 'B',
                    points: [
                        [300, 150],
                        [152, 220],
                    ],
                },
            ],
        };
        expect(padPageProblems(crossing).join('|')).toContain('lines A and B cross');
        const over = { ...base, labelBoxes: [{ key: 'A', box: box(250, 150) }] };
        expect(padPageProblems(over).join('|')).toContain('label A lies over the drawing');
        const through = {
            ...base,
            lines: [
                {
                    key: 'B',
                    points: [
                        [300, 130],
                        [20, 130],
                    ],
                },
            ],
        };
        expect(padPageProblems(through).join('|')).toContain('line B lies over label A');
    });

    it('PADREF-05: names a tap area under 44 px and text under 14 px', () => {
        expect(padPageProblems({ ...base, taps: [box(0, 0, 40, 40)] })[0]).toContain('40 px');
        expect(padPageProblems({ ...base, text: [13] })[0]).toContain('13.0 px');
    });

    it('PADREF-02: names a faded label under 4.5:1', () => {
        const faded = { fg: 'rgb(60, 60, 55)', bg: 'rgb(31, 32, 28)' };
        expect(padPageProblems({ ...base, faded })[0]).toContain('faded text');
    });
});

describe('PADREF-83: the demo fails when a pad-bearing pack draws no pad', () => {
    it('lists both games of the pinned Ship of Harkinian pack, whose Ref names a pad', () => {
        expect([...PAD_DEMO_GAMES].sort()).toEqual(['2ship2harkinian', 'ship-of-harkinian']);
    });

    it('fails a full run in which no pad was drawn, naming each game, and excuses a partial run', () => {
        const missed = padMissed(undefined);
        expect(missed).toHaveLength(2);
        expect(missed.join('|')).toContain('ship-of-harkinian');
        expect(padMissed('ship-of-harkinian')).toEqual([]);
    });
});

describe('PADREF-87: a run over some games says which pads were measured', () => {
    it('names the games measured and the ones not, in a partial run', () => {
        const seen = new Set(['ship-of-harkinian']);
        const note = padSeenNote('ship-of-harkinian', seen, PAD_DEMO_GAMES);
        expect(note).toContain('measured in ship-of-harkinian');
        expect(note).toContain('not measured in 2ship2harkinian');
    });

    it('says so when none of the wanted games drew a pad', () => {
        expect(padSeenNote('x', new Set(), PAD_DEMO_GAMES)).toContain('not measured in');
    });
});
