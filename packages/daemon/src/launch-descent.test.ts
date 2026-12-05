import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
    procStatFromText,
    readProcStat,
    wrapperOf,
    type KnownWrapper,
    type ProcStat,
} from './launch-descent.js';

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

describe('readProcStat', () => {
    it("reads this process's parent from the real /proc, and null for one that's gone", () => {
        expect(readProcStat(process.pid)?.ppid).toBe(process.ppid);
        /* above pid_max (4194304 at most), so never a live process */
        expect(readProcStat(2 ** 23)).toBeNull();
    });

    it('throws on a stat line the kernel would not write, rather than call the process gone', () => {
        vi.spyOn(fs, 'readFileSync').mockReturnValueOnce('9 (x) S');
        expect(() => readProcStat(9)).toThrow(/unreadable \/proc\/9\/stat/);
    });
});

/* A fake /proc: pid → [ppid, start time]. */
type Tree = Record<number, [number, number] | undefined>;
function proc(tree: Tree) {
    return (pid: number): ProcStat | null => {
        const entry = tree[pid];
        return entry ? { ppid: entry[0], startTime: String(entry[1]) } : null;
    };
}

/* Steam's chain for a Proton game: reaper (10) → wrapper (20) → pressure-vessel's adverb (30,
 * a subreaper Wine's double-forked processes land on) → game.exe (40); a browser (50) beside. */
const steam = {
    1: [0, 1],
    10: [1, 100],
    20: [10, 200],
    30: [20, 300],
    40: [30, 400],
    50: [1, 500],
} satisfies Tree;
const wrapper: KnownWrapper = { pid: 20, startTime: '200' };

describe('wrapperOf', () => {
    it.each<[string, Tree, number, readonly KnownWrapper[], KnownWrapper | null]>([
        ['a game descended from a connected wrapper', steam, 40, [wrapper], wrapper],
        ['its direct child', steam, 30, [wrapper], wrapper],
        ['a process outside it (a browser)', steam, 50, [wrapper], null],
        ['the wrapper itself (not its own descendant)', steam, 20, [wrapper], null],
        ["the wrapper's ancestors", steam, 10, [wrapper], null],
        ['any game once no wrapper is connected', steam, 40, [], null],
        /* the wrapper exited; the game was reparented to the reaper */
        [
            'a game whose wrapper exited',
            { ...steam, 20: undefined, 30: [10, 300] },
            40,
            [wrapper],
            null,
        ],
        /* the wrapper exited and a new process took its pid, then started the "game" */
        ['a process under a reused wrapper pid', { ...steam, 20: [10, 999] }, 40, [wrapper], null],
        ['a process that has exited', steam, 99, [wrapper], null],
        /* an ancestor exited mid-walk (pid 35 gone before the game was reparented) */
        ['a process whose ancestor vanished', { ...steam, 40: [35, 400] }, 40, [wrapper], null],
    ])('%s', (...[, tree, pid, wrappers, want]) => {
        expect(wrapperOf(pid, wrappers, proc(tree))).toEqual(want);
    });

    it('throws on a parent link that loops, rather than call it "not launched"', () => {
        const loop = proc({ 1: [0, 1], 60: [61, 6], 61: [60, 7] });
        expect(() => wrapperOf(60, [wrapper], loop)).toThrow(/deeper than/);
    });

    it('finds the right one of several wrappers', () => {
        const other: KnownWrapper = { pid: 50, startTime: '500' };
        const tree = { ...steam, 51: [50, 510] } satisfies Tree;
        expect(wrapperOf(51, [wrapper, other], proc(tree))).toEqual(other);
        expect(wrapperOf(40, [wrapper, other], proc(tree))).toEqual(wrapper);
    });
});
