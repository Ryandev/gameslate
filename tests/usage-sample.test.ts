import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
    formatUsage,
    main,
    parseProcStat,
    parseProcStatusRssKb,
    summariseUsage,
} from '../tools/usage-sample.mjs';

/* utime 150 and stime 50 are fields 14 and 15; the name holds a space and a bracket. */
const STAT = '42 (game slate)) S 1 42 42 0 -1 4194560 100 0 0 0 150 50 0 0 20 0 8 0 1000 1 1';

describe('usage-sample', () => {
    it('PRINCIPLES-20: CPU time is utime plus stime, past a name with brackets', () => {
        expect(parseProcStat(STAT)).toBe(200);
        expect(() => parseProcStat('42 (x) S 1')).toThrow('utime');
    });

    it('PRINCIPLES-20: memory is the VmRSS line in kB', () => {
        expect(parseProcStatusRssKb('Name:\tx\nVmRSS:\t  307200 kB\nThreads:\t4')).toBe(307200);
        expect(() => parseProcStatusRssKb('Name:\tx')).toThrow('VmRSS');
    });

    it('PRINCIPLES-20: CPU is the change between samples, not the average since start', () => {
        const summary = summariseUsage(
            [
                { atMs: 0, cpuTicks: 100000, rssKb: 102400 },
                { atMs: 1000, cpuTicks: 100010, rssKb: 204800 },
                { atMs: 2000, cpuTicks: 100110, rssKb: 102400 },
            ],
            100,
        );
        expect(summary.meanCpuCores).toBeCloseTo(0.55);
        expect(summary.peakCpuCores).toBeCloseTo(1);
        expect(summary.meanRssMb).toBeCloseTo(133.33, 1);
        expect(summary.peakRssMb).toBe(200);
        expect(summary.intervalSeconds).toBe(1);
    });

    it('PRINCIPLES-20: fewer than two samples, or samples out of order, fail', () => {
        expect(() => summariseUsage([{ atMs: 0, cpuTicks: 0, rssKb: 1 }], 100)).toThrow(
            'at least 2',
        );
        expect(() =>
            summariseUsage(
                [
                    { atMs: 5, cpuTicks: 0, rssKb: 1 },
                    { atMs: 5, cpuTicks: 0, rssKb: 1 },
                ],
                100,
            ),
        ).toThrow('time order');
    });

    it('PRINCIPLES-20: the line says how it was taken', () => {
        const line = formatUsage(
            {
                samples: 61,
                intervalSeconds: 1,
                meanCpuCores: 0.014,
                peakCpuCores: 0.05,
                meanRssMb: 300,
                peakRssMb: 320,
            },
            1234,
            '2026-12-24',
        );
        expect(line).toContain('2026-12-24: mean 1.4% of one core (peak 5.0%)');
        expect(line).toContain('pid 1234, 61 samples 1.0 s apart');
        expect(line).toContain('/proc/<pid>/stat deltas');
    });

    /* A reader that serves `good` samples, then fails as a process that has ended does. */
    function fakeDeps(good: number, hasProc = true) {
        const out: string[] = [];
        const err: string[] = [];
        let reads = 0;
        let clock = 0;
        const deps = {
            readFile: (file: string) => {
                if (file.endsWith('/stat')) {
                    if (reads++ >= good) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
                    return STAT;
                }
                return 'VmRSS:\t 1024 kB';
            },
            sleep: async () => {},
            now: () => (clock += 1000),
            hasProc: () => hasProc,
            today: () => '2026-12-25',
            out: (line: string) => out.push(line),
            err: (line: string) => err.push(line),
        };
        return { deps, out, err };
    }

    it('PRINCIPLES-20: a process that ends early prints what was taken and exits 2', async () => {
        const { deps, out, err } = fakeDeps(3);
        expect(await main(['--pid', '7', '--seconds', '10'], deps)).toBe(2);
        expect(out[0]).toContain('3 samples');
        expect(err.join('\n')).toContain('process 7 cannot be read (it ended');
        expect(err.join('\n')).toContain('ended early, after 3 samples');
    });

    it('PRINCIPLES-20: a process gone before two samples is one line and exit 1', async () => {
        const { deps, out, err } = fakeDeps(1);
        expect(await main(['--pid', '7', '--seconds', '10'], deps)).toBe(1);
        expect(out).toEqual([]);
        expect(err).toEqual([expect.stringContaining('usage-sample: process 7 cannot be read')]);
        expect(err[0]).toContain('ESRCH');
    });

    it('PRINCIPLES-20: no /proc says it needs Linux, apart from a gone process', async () => {
        const { deps, err } = fakeDeps(0, false);
        expect(await main(['--pid', '7'], deps)).toBe(1);
        expect(err).toEqual([expect.stringContaining('needs Linux /proc')]);
    });

    it('PRINCIPLES-20: a full run exits 0, and --seconds above 3600 is refused', async () => {
        const full = fakeDeps(99);
        expect(await main(['--pid', '7', '--seconds', '3'], full.deps)).toBe(0);
        expect(full.out[0]).toContain('4 samples');
        const long = fakeDeps(99);
        expect(await main(['--pid', '7', '--seconds', '3601'], long.deps)).toBe(1);
        expect(long.err[0]).toContain('2 to 3600');
        expect(long.out).toEqual([]);
    });

    /* Deps whose clock moves 1 s per sample; `statOf(n)` is the nth /proc stat read. */
    function busyDeps(statOf: (n: number) => string, status = 'VmRSS:\t 1024 kB') {
        const out: string[] = [];
        const err: string[] = [];
        const sleeps: number[] = [];
        let statReads = 0;
        let clock = 0;
        const deps = {
            readFile: (file: string) => (file.endsWith('/stat') ? statOf(statReads++) : status),
            sleep: (ms: number) => {
                sleeps.push(ms);
                return Promise.resolve();
            },
            now: () => (clock += 1000),
            hasProc: () => true,
            today: () => '2026-12-25',
            out: (line: string) => out.push(line),
            err: (line: string) => err.push(line),
        };
        return { deps, out, err, sleeps };
    }
    const statWithTicks = (ticks: number) =>
        `42 (x) S 1 42 42 0 -1 0 0 0 0 0 ${ticks} 0 0 0 20 0 1 0 1 1 1`;

    it('PRINCIPLES-20: the printed CPU is the tick change over 100 Hz and the elapsed seconds', async () => {
        const { deps, out, sleeps } = busyDeps(n => statWithTicks(n * 50));
        expect(await main(['--pid', '7', '--seconds', '2'], deps)).toBe(0);
        expect(out[0]).toContain('mean 50.0% of one core (peak 50.0%)');
        expect(sleeps).toEqual([1000, 1000]);
    });

    it('PRINCIPLES-20: --seconds takes 2 and 3600, and refuses 1', async () => {
        const low = busyDeps(n => statWithTicks(n));
        expect(await main(['--pid', '7', '--seconds', '1'], low.deps)).toBe(1);
        expect(low.err[0]).toContain('2 to 3600');
        const high = busyDeps(n => statWithTicks(n));
        expect(await main(['--pid', '7', '--seconds', '3600'], high.deps)).toBe(0);
        expect(high.out[0]).toContain('3601 samples');
    });

    it('PRINCIPLES-20: a /proc file in an unexpected form says which, not that the process ended', async () => {
        const noStat = busyDeps(() => '42 (x) S 1');
        expect(await main(['--pid', '7', '--seconds', '2'], noStat.deps)).toBe(1);
        expect(noStat.err.join('\n')).toContain('/proc/7/stat');
        expect(noStat.err.join('\n')).toContain('utime');
        expect(noStat.err.join('\n')).not.toContain('it ended');
        const noRss = busyDeps(() => statWithTicks(1), 'Name:\tx');
        expect(await main(['--pid', '7', '--seconds', '2'], noRss.deps)).toBe(1);
        expect(noRss.err.join('\n')).toContain('/proc/7/status');
        expect(noRss.err.join('\n')).toContain('VmRSS');
        expect(noRss.err.join('\n')).not.toContain('it ended');
    });

    it('PRINCIPLES-20: run from a path with a space, it does not exit 0 silently', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage sample '));
        try {
            const script = path.join(dir, 'usage-sample.mjs');
            fs.copyFileSync(path.resolve(import.meta.dirname, '../tools/usage-sample.mjs'), script);
            const run = promisify(execFile)(process.execPath, [
                script,
                '--pid',
                '2147483646',
                '--seconds',
                '2',
            ]);
            const failure = await run.then(
                () => null,
                (error: { code: number; stderr: string }) => error,
            );
            expect(failure?.code).toBe(1);
            expect(failure?.stderr).toMatch(
                /^usage-sample: (process 2147483646 cannot be read|needs Linux)/,
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
