import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Landing } from '../tools/ui-check-reading-landing.mjs';
import {
    LANDING_WAIT_MS,
    SETTLE_LIMIT_MS,
    describeLanding,
    landed,
} from '../tools/ui-check-reading-landing.mjs';

const off: Landing = {
    rowFound: true,
    rowTop: 912.5,
    rowBottom: 960,
    viewportHeight: 780,
    scrollTop: 4210,
    scrollHeight: 9000,
    clientHeight: 700,
    reportOpen: true,
    marked: true,
    focused: true,
    onScreen: false,
    waitedMs: 4003,
};

describe('the Details check (REPORTS-52)', () => {
    it('REPORTS-52: a failure prints the row, window, scroller, wait, flags and the settle limit', () => {
        const said = describeLanding(off);
        for (const part of [
            'row top 912.5 bottom 960 of a 780 px window',
            'scrollTop 4210',
            'scrollHeight 9000',
            'clientHeight 700',
            'waited 4003 ms',
            'the settle limit is 3000 ms',
            'reportOpen true, marked true, focused true, onScreen false',
        ])
            expect(said).toContain(part);
    });

    it('REPORTS-52: a missing row is said, not printed as numbers', () => {
        const said = describeLanding({
            ...off,
            rowFound: false,
            rowTop: null,
            rowBottom: null,
            scrollTop: null,
            scrollHeight: null,
            clientHeight: null,
            marked: false,
            focused: false,
        });
        expect(said).toContain('no row, in a 780 px window');
        expect(said).toContain('scrollTop none');
    });

    it('REPORTS-52: it passes only when Report a problem is open and the row is marked, focused and on screen', () => {
        expect(landed({ ...off, onScreen: true })).toBe(true);
        expect(landed(off)).toBe(false);
        for (const k of ['reportOpen', 'marked', 'focused'] as const)
            expect(landed({ ...off, onScreen: true, [k]: false })).toBe(false);
    });

    it('REPORTS-52: it waits longer than the app settles, and the limit is the app’s', () => {
        const src = fs.readFileSync('packages/web/src/panels/settle-into-view.ts', 'utf8');
        expect(src).toContain(`export const SETTLE_LIMIT_MS = ${SETTLE_LIMIT_MS};`);
        expect(LANDING_WAIT_MS).toBeGreaterThan(SETTLE_LIMIT_MS);
    });
});
