/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    SETTLE_LIMIT_MS,
    SETTLE_STABLE_FRAMES,
    SETTLE_STABLE_MS,
    settleIntoView,
    type SettleClock,
} from './settle-into-view.js';

/* A clock the test steps by hand: each frame advances it by FRAME_MS and runs what was asked. */
const FRAME_MS = 16;
function steppedClock() {
    let t = 0;
    let queued: (() => void) | null = null;
    const clock: SettleClock = {
        now: () => t,
        frame: run => {
            queued = run;
            return 1;
        },
        cancelFrame: () => {
            queued = null;
        },
    };
    const step = (frames = 1) => {
        for (let i = 0; i < frames && queued; i++) {
            t += FRAME_MS;
            const run = queued;
            queued = null;
            run();
        }
    };
    return { clock, step, running: () => queued !== null, wait: (ms: number) => (t += ms) };
}

/* A row whose top the test moves, as content laid out above it would */
function row() {
    const el = document.createElement('li');
    document.body.append(el);
    let top = 5000;
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 300, 80));
    const scrolls = vi.fn(() => {
        top = 350;
    });
    el.scrollIntoView = scrolls;
    return { el, scrolls, moveBy: (px: number) => (top += px) };
}

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

describe('REPORTS-25: the problem stays in view while Settings lays out', () => {
    it('scrolls again each time content above moves the row, then stops once it stays put', () => {
        const { clock, step, running } = steppedClock();
        const r = row();
        settleIntoView(r.el, clock);
        expect(r.scrolls).toHaveBeenCalledTimes(1);
        step(3);
        r.moveBy(7000);
        step();
        expect(r.scrolls).toHaveBeenCalledTimes(2);
        step(Math.ceil(SETTLE_STABLE_MS / FRAME_MS) + 1);
        expect(running()).toBe(false);
        expect(r.scrolls).toHaveBeenCalledTimes(2);
    });

    it('does not call the page still after one slow frame: it needs frames, not only time', () => {
        const { clock, step, running, wait } = steppedClock();
        const r = row();
        settleIntoView(r.el, clock);
        wait(SETTLE_STABLE_MS + 50);
        step();
        expect(running()).toBe(true);
        r.moveBy(7000);
        step();
        expect(r.scrolls).toHaveBeenCalledTimes(2);
        step(SETTLE_STABLE_FRAMES + Math.ceil(SETTLE_STABLE_MS / FRAME_MS));
        expect(running()).toBe(false);
    });

    it('stops at the limit however long the page keeps moving', () => {
        const { clock, step, running } = steppedClock();
        const r = row();
        settleIntoView(r.el, clock);
        for (let i = 0; i < SETTLE_LIMIT_MS / FRAME_MS + 2 && running(); i++) {
            r.moveBy(10);
            step();
        }
        expect(running()).toBe(false);
    });

    it("stops at the player's first scroll, so it never fights them", () => {
        const { clock, step, running } = steppedClock();
        const r = row();
        settleIntoView(r.el, clock);
        window.dispatchEvent(new Event('wheel'));
        expect(running()).toBe(false);
        r.moveBy(7000);
        step();
        expect(r.scrolls).toHaveBeenCalledTimes(1);
    });

    it('stops when the block unmounts (the returned stop)', () => {
        const { clock, running } = steppedClock();
        const r = row();
        const stop = settleIntoView(r.el, clock);
        stop();
        expect(running()).toBe(false);
    });
});
