import { describe, expect, it } from 'vitest';
import {
    formatUsage,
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
});
