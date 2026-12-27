import { describe, expect, it } from 'vitest';
import {
    SIZES,
    judgeBusy,
    judgeIdle,
    judgeUnknown,
    madeUpJob,
    type CogBox,
    type CogMeasure,
} from '../tools/ui-check-busy.mjs';

const box = (left: number, top: number, w: number, h: number): CogBox => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
    w,
    h,
});
const header = [box(0, 0, 100, 56), box(100, 6, 150, 44), box(0, 0, 360, 56)];

/* the cog at 300,6: 44 x 44 with a 1 px border; the gear 24 px in its middle (up 4 when busy) */
const idle = (): CogMeasure => ({
    cog: box(300, 6, 44, 44),
    border: { left: 1, top: 1 },
    gear: box(310, 16, 24, 24),
    bar: null,
    fill: null,
    fillImage: 'none',
    animation: 'none',
    unknown: false,
    badge: null,
    gearColour: 'rgb(240, 240, 240)',
    background: 'rgb(20, 20, 20)',
    borderColour: 'rgb(60, 60, 60)',
    open: false,
    others: header,
});
const busy = (): CogMeasure => ({
    ...idle(),
    gear: box(310, 12, 24, 24),
    bar: box(309, 40, 26, 3),
    fill: { w: 16, colour: 'rgb(240, 240, 240)' },
});

const run = (judge: (expect: (ok: boolean, msg: string) => void) => void) => {
    const said: string[] = [];
    judge((ok, msg) => void (ok || said.push(msg)));
    return said;
};

describe('the cog and its bar (NOTICE-02, 03, 04)', () => {
    it('measures the three widths of the ticket', () => {
        expect(SIZES).toEqual([360, 390, 820]);
        expect(madeUpJob(true)).toMatchObject({ state: 'running', total: 68, done: 41 });
        expect(madeUpJob(false)).toMatchObject({ total: 0 });
    });

    it('NOTICE-02: passes a cog that is 44 x 44 with its gear centred, and a bar that came with 4 px of lift', () => {
        expect(run(e => judgeIdle('x', idle(), e))).toEqual([]);
        expect(run(e => judgeBusy('x', idle(), busy(), e))).toEqual([]);
    });

    it('NOTICE-02: fails a cog that grows or moves with a job, a header that moves, a gear that does not lift', () => {
        const grown = { ...busy(), cog: box(300, 6, 44, 48) };
        expect(run(e => judgeBusy('x', idle(), grown, e)).join()).toMatch(/moved or changed size/);
        const moved = {
            ...busy(),
            others: [header[0] ?? null, box(100, 8, 150, 44), header[2] ?? null],
        };
        expect(run(e => judgeBusy('x', idle(), moved, e)).join()).toMatch(/header moved/);
        const still = { ...busy(), gear: idle().gear };
        expect(run(e => judgeBusy('x', idle(), still, e)).join()).toMatch(/gear moved up 0/);
        const small = { ...idle(), cog: box(300, 6, 34, 34) };
        expect(run(e => judgeIdle('x', small, e)).join()).toMatch(/34 x 34/);
    });

    it('NOTICE-03: fails a bar that is not 3 high, 8 in and 6 up, or a number over the gear, or a pale gear', () => {
        const thick = { ...busy(), bar: box(309, 38, 26, 5) };
        expect(run(e => judgeBusy('x', idle(), thick, e)).join()).toMatch(/5 px high/);
        const wide = { ...busy(), bar: box(302, 40, 40, 3) };
        expect(run(e => judgeBusy('x', idle(), wide, e)).join()).toMatch(/px in from the sides/);
        const low = { ...busy(), bar: box(309, 43, 26, 3) };
        expect(run(e => judgeBusy('x', idle(), low, e)).join()).toMatch(/px from the bottom/);
        const covered = { ...busy(), badge: box(330, 12, 18, 18) };
        expect(run(e => judgeBusy('x', idle(), covered, e)).join()).toMatch(/number covers/);
        const dim = {
            ...busy(),
            gearColour: 'rgb(40, 40, 40)',
            fill: { w: 16, colour: 'rgb(40, 40, 40)' },
        };
        expect(run(e => judgeBusy('x', idle(), dim, e)).join()).toMatch(/under 3:1/);
    });

    it('NOTICE-03: open, the border is red and the gear white', () => {
        const open = {
            ...busy(),
            open: true,
            borderColour: 'rgb(200, 62, 43)',
            gearColour: 'rgb(255, 255, 255)',
            fill: { w: 16, colour: 'rgb(255, 255, 255)' },
        };
        expect(run(e => judgeBusy('x', idle(), open, e))).toEqual([]);
        const gold = { ...open, gearColour: 'rgb(200, 162, 74)' };
        expect(run(e => judgeBusy('x', idle(), gold, e)).join()).toMatch(/not white/);
    });

    it('NOTICE-04: parts not counted slide, and with reduced motion are still, striped and full', () => {
        const slide = {
            ...busy(),
            unknown: true,
            animation: 'fm-cog-slide',
            fill: { w: 9, colour: 'rgb(240, 240, 240)' },
        };
        expect(run(e => judgeUnknown('x', slide, false, e))).toEqual([]);
        expect(
            run(e => judgeUnknown('x', { ...slide, animation: 'none' }, false, e)).join(),
        ).toMatch(/does not slide/);
        const still = {
            ...slide,
            animation: 'none',
            fill: { w: 26, colour: 'rgb(240, 240, 240)' },
            fillImage: 'repeating-linear-gradient(-45deg, red 0px, transparent 4px)',
        };
        expect(run(e => judgeUnknown('x', still, true, e))).toEqual([]);
        expect(
            run(e => judgeUnknown('x', { ...still, animation: 'fm-cog-slide' }, true, e)).join(),
        ).toMatch(/still moves/);
        expect(
            run(e => judgeUnknown('x', { ...still, fill: { w: 9, colour: 'x' } }, true, e)).join(),
        ).toMatch(/wide/);
        expect(
            run(e => judgeUnknown('x', { ...still, fillImage: 'none' }, true, e)).join(),
        ).toMatch(/not striped/);
    });
});
