import { describe, expect, it } from 'vitest';
import { padPageProblems } from '../tools/ui-check-pad.mjs';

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

describe('PADREF-31: padPageProblems (the drawn page check)', () => {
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
        expect(padPageProblems({ ...base, faded })[0]).toContain('faded label');
    });
});
