import { act } from 'react';
import type { JobStatus, PluginsResponse } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { pluginsData } from '../testing/plugins.js';
import { DONE_LINGER_MS, useBusy, type BusyTimers } from './useBusy.js';

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
    id: 1,
    gameId: 'game-a',
    folder: 'f',
    state: 'running',
    total: 10,
    done: 4,
    built: 4,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
    ...over,
});
const data = (j: JobStatus | null): PluginsResponse => pluginsData({ job: j });

/* a clock the test steps */
function clock() {
    let now = 0;
    const waiting = new Map<number, { at: number; fn: () => void }>();
    let next = 1;
    const timers: BusyTimers = {
        set: (fn, ms) => {
            waiting.set(next, { at: now + ms, fn });
            return next++;
        },
        clear: id => void waiting.delete(id),
    };
    const step = (ms: number) =>
        act(() => {
            now += ms;
            for (const [id, w] of [...waiting]) {
                if (w.at <= now) {
                    waiting.delete(id);
                    w.fn();
                }
            }
        });
    return { timers, step };
}

describe('how a job ends (NOTICE-09, 10)', () => {
    it('NOTICE-01: a running job is busy; the PC out of reach, or no job, is not', () => {
        const { timers } = clock();
        let d: PluginsResponse | null = data(job());
        let connected = true;
        const h = renderHook(() => useBusy(d, connected, timers));
        expect(h.result.current.busy?.job.id).toBe(1);
        connected = false;
        h.rerender();
        expect(h.result.current.busy).toBeNull();
        connected = true;
        d = data(null);
        h.rerender();
        expect(h.result.current.busy).toBeNull();
    });

    it('NOTICE-09: done fills the bar and takes it away after a second, saying nothing', () => {
        const { timers, step } = clock();
        let d = data(job());
        const h = renderHook(() => useBusy(d, true, timers));
        d = data(job({ state: 'done', done: 10 }));
        h.rerender();
        expect(h.result.current.busy?.fraction).toBe(1);
        step(DONE_LINGER_MS - 1);
        expect(h.result.current.busy).not.toBeNull();
        step(1);
        expect(h.result.current.busy).toBeNull();
    });

    it('NOTICE-09: a job that was done before this screen saw it run is history, not a bar', () => {
        const { timers } = clock();
        const h = renderHook(() => useBusy(data(job({ state: 'done', done: 10 })), true, timers));
        expect(h.result.current.busy).toBeNull();
    });

    it('NOTICE-09: failed and cancelled take the bar away at once', () => {
        for (const state of ['failed', 'cancelled'] as const) {
            const { timers } = clock();
            let d = data(job());
            const h = renderHook(() => useBusy(d, true, timers));
            d = data(job({ state }));
            h.rerender();
            expect(h.result.current.busy).toBeNull();
        }
    });

    it('NOTICE-10: a screen reader is told of the start once and of the end once, never the count', () => {
        const { timers } = clock();
        let d = data(null);
        const heard: string[] = [];
        const h = renderHook(() => useBusy(d, true, timers));
        const hear = () => {
            const s = h.result.current.said;
            if (s && heard.at(-1) !== s) heard.push(s);
        };
        d = data(job());
        h.rerender();
        hear();
        d = data(job({ done: 5 }));
        h.rerender();
        hear();
        d = data(job({ state: 'done', done: 10 }));
        h.rerender();
        hear();
        expect(heard).toEqual(['GameSlate is busy', 'GameSlate is done']);
        expect(heard.join(' ')).not.toMatch(/\d/);
        vi.restoreAllMocks();
    });

    it('NOTICE-10: a cancelled and a failed build are each said in words about the build, never as GameSlate stopping', () => {
        const heard: Record<string, string[]> = {};
        for (const state of ['cancelled', 'failed'] as const) {
            const { timers } = clock();
            let d = data(job());
            const h = renderHook(() => useBusy(d, true, timers));
            d = data(job({ state }));
            h.rerender();
            heard[state] = [h.result.current.said];
        }
        expect(heard).toEqual({
            cancelled: ['Map building stopped'],
            failed: ['Map building failed'],
        });
    });

    it('NOTICE-10: the PC going out of reach and back mid-job is not an ending, nor a second start', () => {
        const { timers } = clock();
        let connected = true;
        const d = data(job());
        const heard: string[] = [];
        const h = renderHook(() => useBusy(d, connected, timers));
        const hear = () => {
            const s = h.result.current.said;
            if (s && heard.at(-1) !== s) heard.push(s);
        };
        hear();
        connected = false;
        h.rerender();
        hear();
        connected = true;
        h.rerender();
        hear();
        expect(heard).toEqual(['GameSlate is busy']);
    });
});
