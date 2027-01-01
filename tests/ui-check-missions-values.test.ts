import { describe, expect, it } from 'vitest';
import { valueProblems, type DrawnList } from '../tools/missions-value-problems.mjs';

/* the numbers the browser check (ui-check-missions-pictures.mjs) reads from a phone and an iPad */
const box = (left: number, right: number, top: number, bottom: number) => ({
    left,
    right,
    top,
    bottom,
});
const plain = { opacity: '1', marks: 0 };
const marked = { opacity: '1', marks: 1 };
const done = { opacity: '0.65', marks: 1 };
const title = { box: box(20, 100, 10, 23), lines: 1, past: -260 };
const beside = box(300, 360, 10, 23);
const under = box(20, 350, 23, 36);

const best: DrawnList = { title, line: under, rows: [plain, plain] };
const levels: DrawnList = { title, line: beside, rows: [done, marked] };
const long: DrawnList = {
    title: { box: box(20, 350, 10, 36), lines: 2, past: -4 },
    line: null,
    rows: [plain],
};
const wideLong: DrawnList = { ...long, title: { ...title, past: -100 } };
type Over = { best?: Partial<DrawnList>; levels?: Partial<DrawnList>; long?: Partial<DrawnList> };
const onPhone = (over: Over = {}) =>
    valueProblems(
        {
            lists: [
                { ...best, ...over.best },
                { ...levels, ...over.levels },
                { ...long, ...over.long },
            ],
            overflowX: 0,
        },
        false,
    );

describe('valueProblems', () => {
    it('MISSIONS-77: finds nothing wrong in the lists as they should be drawn', () => {
        expect(onPhone()).toEqual([]);
        const wide = { lists: [{ ...best, line: beside }, levels, wideLong], overflowX: 0 };
        expect(valueProblems(wide, true)).toEqual([]);
    });

    it.each([
        ['a mark on a value', { best: { rows: [plain, marked] } }, 'a value has a mark'],
        [
            'a dimmed value',
            { best: { rows: [{ ...plain, opacity: '0.65' }, plain] } },
            'a value is dimmed',
        ],
        ['a status with no mark', { levels: { rows: [done, plain] } }, 'lost its mark'],
        ['a done row not dimmed', { levels: { rows: [marked, marked] } }, 'no longer dimmed'],
        ['a list that was not drawn', { best: { rows: [] } }, 'were not drawn'],
    ])('MISSIONS-77: reports %s', (_what, over, said) => {
        expect(onPhone(over).join()).toContain(said);
    });

    it.each([
        [
            'a heading broken over two lines',
            { best: { title: { ...title, lines: 2 } } },
            'takes 2 lines',
        ],
        [
            'a sentence squeezed in beside it on a phone',
            { best: { line: beside } },
            'not under its heading',
        ],
        ['a short line sent under', { levels: { line: under } }, 'not beside its heading'],
        [
            'a line that touches its heading',
            { levels: { line: box(101, 360, 10, 23) } },
            'not beside its heading',
        ],
        [
            'a long heading kept to one line, past its box',
            { long: { title: { ...title, past: 27 } } },
            'runs out of its box',
        ],
        ['a long heading that fits after all', { long: { title } }, 'nothing was asked'],
    ])('MISSIONS-77: reports %s', (_what, over, said) => {
        expect(onPhone(over).join()).toContain(said);
    });

    it('MISSIONS-77: reports a sentence under its heading where there is room beside it', () => {
        expect(
            valueProblems({ lists: [best, levels, wideLong], overflowX: 0 }, true).join(),
        ).toContain('not beside its heading');
    });
});
