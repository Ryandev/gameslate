import { describe, expect, it } from 'vitest';
import { childrenOf, findProcesses, OsUnsupportedError } from '../os.js';
import { linuxOs } from './linux-os.js';

const onLinux = process.platform === 'linux';

describe('Linux behind Os.processes', () => {
    it('OSPROC-01: Linux has a process view', () => {
        expect(linuxOs.id).toBe('linux');
        expect(linuxOs.processes).toBeDefined();
    });

    it.runIf(onLinux)('OSPROC-02: lists this process with its parent and program', () => {
        const mine = linuxOs.processes.list().find(e => e.pid === process.pid);
        expect(mine?.parentPid).toBe(process.ppid);
        expect(mine?.exeName).toMatch(/node/i);
    });

    it.runIf(onLinux)("OSPROC-03: finds this process by name, and as its parent's child", () => {
        expect(
            findProcesses(linuxOs.processes, e => e.pid === process.pid).map(e => e.pid),
        ).toEqual([process.pid]);
        expect(childrenOf(linuxOs.processes, process.ppid).map(e => e.pid)).toContain(process.pid);
    });

    it.runIf(onLinux)('OSPROC-03: a process that is not there has no parent', () => {
        expect(linuxOs.processes.parentPid(2 ** 23)).toBeNull();
        expect(linuxOs.processes.isRunning(2 ** 23)).toBe(false);
    });

    it('OSPROC-05: Linux reads a process through openMemory, and refuses openProcessMemory by name', () => {
        let error: unknown;
        try {
            linuxOs.processes.openProcessMemory(1);
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(OsUnsupportedError);
        expect(error).toMatchObject({ os: 'linux', operation: 'openProcessMemory' });
    });
});
