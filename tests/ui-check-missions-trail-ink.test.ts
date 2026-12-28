import { describe, expect, it } from 'vitest';
import { trailInkProblems } from '../tools/missions-trail-ink.mjs';

/* Zelda's gold page: its bottom is where the plain page ink is only 4.40:1 (THEME-02 wants 4.5) */
const PAGE = { pageTop: '#d8c99a', pageBottom: '#947b43' };
const PLAIN_INK = '#1a1712';
/* the page ink pushed on, as the stylesheet does (5.10:1 there) */
const PUSHED_INK = '#0e0c08';
/* what a done name was before MISSIONS-52 (--muted) and a not-done one (--ink-strong) */
const MUTED = '#a7a498';
const WHITE = '#ffffff';

const trail = (done: string, next: string, later: string) => ({
    ...PAGE,
    names: [
        { state: 'done' as const, colour: done },
        { state: 'next' as const, colour: next },
        { state: 'later' as const, colour: later },
    ],
});

describe('trailInkProblems', () => {
    it('MISSIONS-52: names pushed darker than the page ink pass on the gold bottom', () => {
        expect(trailInkProblems(trail(PUSHED_INK, PUSHED_INK, PUSHED_INK))).toEqual([]);
    });

    it('MISSIONS-52: the colours the names had before it fail, a done one and a not-done one', () => {
        expect(trailInkProblems(trail(MUTED, PUSHED_INK, PUSHED_INK)).join()).toContain('done');
        expect(trailInkProblems(trail(PUSHED_INK, WHITE, PUSHED_INK)).join()).toContain('next');
        expect(trailInkProblems(trail(PUSHED_INK, PUSHED_INK, WHITE)).join()).toContain('later');
    });

    it("MISSIONS-52: the plain page ink on Zelda gold's bottom (4.40:1) fails, each state", () => {
        const problems = trailInkProblems(trail(PLAIN_INK, PLAIN_INK, PLAIN_INK));
        expect(problems).toHaveLength(3);
        expect(problems[0]).toContain('4.4');
    });

    it('MISSIONS-52: a name lighter than the page fails even where the ratio would be enough', () => {
        const problems = trailInkProblems({
            pageTop: '#101010',
            pageBottom: '#202020',
            names: [
                { state: 'done', colour: WHITE },
                { state: 'next', colour: WHITE },
                { state: 'later', colour: WHITE },
            ],
        });
        expect(problems.join()).toContain('not darker than the page');
    });

    it('MISSIONS-52: a trail with no next step drawn fails, it judged nothing', () => {
        const problems = trailInkProblems({
            ...PAGE,
            names: [
                { state: 'done', colour: PUSHED_INK },
                { state: 'later', colour: PUSHED_INK },
            ],
        });
        expect(problems.join()).toContain('no next step');
    });
});
