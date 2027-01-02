import { describe, expect, it } from 'vitest';
import {
    growth,
    measuredEnv,
    parseCpuTime,
    heapSpaceTable,
    nodeArgsLine,
    parsePsLine,
    parseSmapsRollup,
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
    ownKb: null,
});

/* the shape of a real /proc/<pid>/smaps_rollup */
const SMAPS_ROLLUP = `55d0c1a00000-7ffd5a3f1000 ---p 00000000 00:00 0                          [rollup]
Rss:              215304 kB
Pss:              201112 kB
Pss_Dirty:        180000 kB
Shared_Clean:      14000 kB
Shared_Dirty:          0 kB
Private_Clean:     20480 kB
Private_Dirty:    180632 kB
Referenced:       215304 kB
`;

describe('parseSmapsRollup', () => {
    it('reads the four figures; own memory is Private_Clean plus Private_Dirty', () => {
        expect(parseSmapsRollup(SMAPS_ROLLUP)).toEqual({
            rssKb: 215304,
            pssKb: 201112,
            privateCleanKb: 20480,
            privateDirtyKb: 180632,
            ownKb: 201112,
        });
    });

    it('refuses a text with neither private key', () => {
        expect(() => parseSmapsRollup('Rss: 1 kB\nPss: 1 kB\n')).toThrow('Private_');
    });

    it('refuses a text with only one of them', () => {
        expect(() => parseSmapsRollup('Private_Clean: 1 kB\nRss: 1 kB\nPss: 1 kB\n')).toThrow(
            'Private_Dirty',
        );
    });
});

describe('nodeArgsLine', () => {
    it('names the args exactly, or says there were none', () => {
        expect(nodeArgsLine(['--max-old-space-size=64', '--jitless'])).toBe(
            'node args: --max-old-space-size=64 --jitless',
        );
        expect(nodeArgsLine([])).toBe('node args: (none)');
    });
});

describe('heapSpaceTable', () => {
    it('has a row per sample and a size and used column per space, in MB', () => {
        const spaces = [
            { name: 'new_space', size: 16 * MB, used: 4 * MB },
            { name: 'old_space', size: 40 * MB, used: 30.5 * MB },
        ];
        const lines = heapSpaceTable([{ ...sample('start', 0, 100), spaces }]).split('\n');
        expect(lines[0]).toBe(
            '| sample | new_space size | new_space used | old_space size | old_space used |',
        );
        expect(lines[2]).toBe('| start | 16.0 | 4.0 | 40.0 | 30.5 |');
    });
});

describe('summaryTable', () => {
    it('has a header, a rule and a row per sample, in MB, and says where own memory is not measured', () => {
        const lines = summaryTable([sample('start', 0, 100), sample('t+60', 60, 110)]).split('\n');
        expect(lines).toHaveLength(4);
        expect(lines[2]).toBe(
            '| start | 0 | 100.0 | 100.0 | n/a (not measured on this OS) | 10.0 | 20.0 | 5.0 | 2.0 | 2.0 |',
        );
        expect(lines[3]).toContain('| t+60 | 60 | 110.0 |');
    });

    it('shows own memory in MB where it was measured', () => {
        const lines = summaryTable([{ ...sample('start', 0, 100), ownKb: 102400 }]).split('\n');
        expect(lines[2]).toContain('| 100.0 | 100.0 | 100.0 | 10.0 |');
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

    it('DEMO-95: drops every GIT_* of the caller, as the MABEL_* and XDG_*', () => {
        const hook = { ...callers, GIT_DIR: '/repo/.git', GIT_INDEX_FILE: '/repo/.git/index' };
        const made = measuredEnv(hook, '/tmp/m', { MABEL_PORT: '1' });
        expect(Object.keys(made).filter(key => key.startsWith('GIT_'))).toEqual([]);
        expect(made.PATH).toBe('/usr/bin');
    });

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

    it('PACKSHOW-23: the Windows home and app-data folders are under the temporary home too, whatever the caller set', () => {
        const windows = measuredEnv(
            { USERPROFILE: 'C:\\Users\\player', APPDATA: 'C:\\Users\\player\\AppData\\Roaming' },
            '/tmp/m',
            {},
        );
        for (const key of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA'])
            expect(windows[key], key).toMatch(/^\/tmp\/m(\/|$)/);
    });

    it('drops any other MABEL_ setting of the caller, keeps the rest, and adds its own', () => {
        expect(env.MABEL_SOMETHING_ELSE).toBeUndefined();
        expect(env.PATH).toBe('/usr/bin');
        expect(env.MABEL_PORT).toBe('1');
    });
});
