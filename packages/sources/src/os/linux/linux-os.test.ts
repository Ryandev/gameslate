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

    it('OSPROC-05: Linux reads a process through openMemory, and refuses emulators by name', () => {
        let error: unknown;
        try {
            linuxOs.processes.emulators();
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(OsUnsupportedError);
        expect(error).toMatchObject({ os: 'linux', operation: 'emulators' });
    });

    it('OSPROC-13: a process that cannot be opened is a refusal, where it was null', () => {
        expect(linuxOs.processes.openMemory(2 ** 23)).toEqual({ refused: 'failed' });
    });

    it.runIf(onLinux)('OSPROC-13: this process opens as the reader it always was', () => {
        const reader = linuxOs.processes.openMemory(process.pid);
        if ('refused' in reader) throw new Error('refused');
        try {
            expect(reader.pid).toBe(process.pid);
            expect(reader.buildId).toMatch(/^[0-9a-f]+$/);
            expect(reader.readableRegions().length).toBeGreaterThan(0);
            expect(reader.sharedReadableRegions().length).toBeGreaterThan(0);
            expect(reader.running()).toBe(true);
        } finally {
            reader.close();
        }
    });
});

describe('what Linux tells the player about a refused open', () => {
    it('OSPROC-11: names no Windows, and carries the OS code when there is one', () => {
        const said = linuxOs.refusalText('retroarch', { refused: 'failed', code: 13 });
        expect(said).toBe("retroarch couldn't be opened for reading (failed, error 13)");
        expect(said).not.toMatch(/windows|administrator/i);
        expect(linuxOs.refusalText('retroarch', { refused: 'access-denied' })).toBe(
            "retroarch couldn't be opened for reading (access-denied)",
        );
    });
});
