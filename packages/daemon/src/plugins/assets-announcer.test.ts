import { describe, expect, it } from 'vitest';
import { AssetsAnnouncer, ASSETS_ANNOUNCE_WINDOW_MS } from './assets-announcer.js';

/* a clock and timers the test moves by hand: nothing here waits on the wall clock */
function fakeTime() {
    let now = 0;
    const timers = new Map<number, { at: number; fn: () => void }>();
    let next = 1;
    return {
        now: () => now,
        setTimer: (fn: () => void, ms: number) => {
            timers.set(next++, { at: now + ms, fn });
        },
        advance(ms: number) {
            const to = now + ms;
            for (;;) {
                const due = [...timers.entries()]
                    .filter(([, t]) => t.at <= to)
                    .sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                timers.delete(due[0]);
                now = due[1].at;
                due[1].fn();
            }
            now = to;
        },
        pending: () => timers.size,
    };
}

function announcer() {
    const time = fakeTime();
    const said: string[] = [];
    const a = new AssetsAnnouncer(id => said.push(id), time);
    return { a, time, said };
}

describe('AssetsAnnouncer', () => {
    it('MAP-54: says the first announcement at once', () => {
        const { a, said } = announcer();
        a.announce('g');
        expect(said).toEqual(['g']);
    });

    it('MAP-54: folds the announcements inside the window into one, sent when it ends', () => {
        const { a, time, said } = announcer();
        a.announce('g');
        for (let i = 0; i < 37; i++) {
            time.advance(10);
            a.announce('g');
        }
        expect(said).toEqual(['g']);
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS - 370 - 1);
        expect(said).toEqual(['g']);
        time.advance(1);
        expect(said).toEqual(['g', 'g']);
        expect(time.pending()).toBe(0);
    });

    it('MAP-54: sends nothing more for a window with no further announcement', () => {
        const { a, time, said } = announcer();
        a.announce('g');
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS * 3);
        expect(said).toEqual(['g']);
    });

    it('MAP-54: an announcement after a quiet window goes out at once again', () => {
        const { a, time, said } = announcer();
        a.announce('g');
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS);
        a.announce('g');
        expect(said).toEqual(['g', 'g']);
    });

    it('MAP-54: the trailing announcement opens a new window', () => {
        const { a, time, said } = announcer();
        a.announce('g');
        a.announce('g');
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS);
        expect(said).toHaveLength(2);
        a.announce('g');
        expect(said).toHaveLength(2);
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS);
        expect(said).toHaveLength(3);
    });

    it("MAP-54: one game's window does not hold back another's", () => {
        const { a, time, said } = announcer();
        a.announce('a');
        a.announce('b');
        a.announce('a');
        a.announce('b');
        expect(said).toEqual(['a', 'b']);
        time.advance(ASSETS_ANNOUNCE_WINDOW_MS);
        expect(said.slice(2).sort()).toEqual(['a', 'b']);
    });
});
