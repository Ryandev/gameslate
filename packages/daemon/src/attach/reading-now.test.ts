import { describe, expect, it } from 'vitest';
import { ReadingNow, shownProgramName } from './reading-now.js';

describe('ReadingNow', () => {
    it('SETTINGS-71: a record lasts from a reader attaching until it ends, and keeps its start when said again', () => {
        let t = 100;
        const reading = new ReadingNow(() => t);
        const by = {
            program: '2s2h.elf',
            pid: 4123,
            buildId: 'abc',
            how: 'launch wrapper',
        } as const;
        reading.begin('mm', by);
        t = 200;
        reading.begin('mm', by);
        expect(reading.list()).toEqual([{ gameId: 'mm', ...by, since: 100 }]);
        t = 300;
        reading.begin('mm', { ...by, pid: 9 });
        expect(reading.list()[0]?.since).toBe(300);
        reading.end('mm');
        expect(reading.list()).toEqual([]);
    });

    it('SETTINGS-84: a process name is plain text cut at 64 characters', () => {
        expect(shownProgramName('soh‮.elf​\n')).toBe('soh.elf');
        expect(shownProgramName('x'.repeat(100))).toHaveLength(64);
        expect(shownProgramName('‮​')).toBeNull();
        const reading = new ReadingNow(() => 0);
        reading.begin('g', { program: 'a‮b', pid: 1, buildId: null, how: 'launch wrapper' });
        expect(reading.list()[0]?.program).toBe('ab');
    });
});
