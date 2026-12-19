import { describe, expect, it } from 'vitest';
import { procStatFromText } from './proc-stat.js';

/* /proc/<pid>/stat with the fields descent reads: pid, comm, state, ppid … starttime (field 22) */
const statLine = (pid: number, comm: string, ppid: number, startTime: number) =>
    `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560 ${Array(12).fill(0).join(' ')} ${startTime} 0 0`;

describe('procStatFromText', () => {
    it.each([
        [statLine(1234, 'wine64', 1200, 9876), { ppid: 1200, startTime: '9876' }],
        /* a command name may hold spaces and parentheses */
        [statLine(77, 'Game (Proton) x', 5, 42), { ppid: 5, startTime: '42' }],
        ['broken', null],
        ['9 (x) S notanumber', null],
        /* cut short before the start time */
        ['9 (x) S 1 9 9 0', null],
    ])('%j → %j', (text, want) => {
        expect(procStatFromText(text)).toEqual(want);
    });
});
