import { describe, expect, it } from 'vitest';
import {
    growth,
    measuredEnv,
    parseCpuTime,
    parsePsLine,
    summaryTable,
} from '../tools/measure-daemon-lib.mjs';

describe('parseCpuTime', () => {
    it.each([
        ['0:12.34', 12.34],
        ['00:01:05', 65],
        ['1:02:03', 3723],
        ['2-01:00:00', 2 * 86400 + 3600],
    ])('reads %s', (text, seconds) => {
        expect(parseCpuTime(text)).toBeCloseTo(seconds);
    });

    it('refuses what is not a time', () => {
        expect(() => parseCpuTime('abc')).toThrow('not a ps CPU time');
    });
});

describe('parsePsLine', () => {
    it('reads rss, vsz and time', () => {
        expect(parsePsLine('  123456 7890123   0:03.50\n')).toEqual({
            rssKb: 123456,
            vszKb: 7890123,
            cpuS: 3.5,
        });
    });

    it('refuses a line of another shape', () => {
        expect(() => parsePsLine('1 2')).toThrow('expected 3 fields');
    });
});

const MB = 1024 * 1024;
const sample = (label: string, atS: number, rssMb: number) => ({
    label,
    atS,
    psRssKb: rssMb * 1024,
    memory: {
        rss: rssMb * MB,
        heapTotal: 20 * MB,
        heapUsed: 10 * MB,
        external: 5 * MB,
        arrayBuffers: 2 * MB,
    },
    cpu: { user: 1_500_000, system: 500_000 },
});

describe('summaryTable', () => {
    it('has a header, a rule and a row per sample, in MB', () => {
        const lines = summaryTable([sample('start', 0, 100), sample('t+60', 60, 110)]).split('\n');
        expect(lines).toHaveLength(4);
        expect(lines[2]).toBe('| start | 0 | 100.0 | 100.0 | 10.0 | 20.0 | 5.0 | 2.0 | 2.0 |');
        expect(lines[3]).toContain('| t+60 | 60 | 110.0 |');
    });
});

describe('growth', () => {
    it('gives the rate per hour over a run of minutes', () => {
        expect(growth([sample('a', 0, 100), sample('b', 600, 110)])).toEqual({
            firstRssMb: 100,
            lastRssMb: 110,
            deltaMb: 10,
            perHourMb: 60,
        });
    });

    it('gives no rate for a run of seconds', () => {
        expect(growth([sample('a', 0, 100), sample('b', 30, 110)]).perHourMb).toBeNull();
    });

    it('refuses no samples', () => {
        expect(() => growth([])).toThrow('no samples');
    });
});

describe('measuredEnv', () => {
    const callers = {
        PATH: '/usr/bin',
        HOME: '/home/user',
        XDG_CONFIG_HOME: '/home/user/c',
        XDG_DATA_HOME: '/home/user/d',
        XDG_CACHE_HOME: '/home/user/k',
        MABEL_INSTALLED_DIR: '/home/user/i',
        MABEL_LOCAL_ASSETS_DIR: '/home/user/a',
        MABEL_SOMETHING_ELSE: 'x',
    };
    const env = measuredEnv(callers, '/tmp/m', { MABEL_PORT: '1' });

    it('puts every folder the daemon uses under the temporary home, whatever the caller set', () => {
        for (const key of [
            'HOME',
            'XDG_CONFIG_HOME',
            'XDG_DATA_HOME',
            'XDG_CACHE_HOME',
            'MABEL_INSTALLED_DIR',
            'MABEL_LOCAL_ASSETS_DIR',
        ]) {
            expect(env[key], key).toMatch(/^\/tmp\/m(\/|$)/);
        }
    });

    it('drops any other MABEL_ setting of the caller, keeps the rest, and adds its own', () => {
        expect(env.MABEL_SOMETHING_ELSE).toBeUndefined();
        expect(env.PATH).toBe('/usr/bin');
        expect(env.MABEL_PORT).toBe('1');
    });
});
