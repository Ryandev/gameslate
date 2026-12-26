import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { osFor } from '../current.js';
import { childrenOf, findProcesses } from '../os.js';
import { memoryJob, MemorySearches } from '../../platforms/common/ram-search.js';
import { loadKernel32 } from './windows-kernel32.js';
import { emulatorProcesses, WindowsProcessMemory } from './windows-memory.js';
import { closeProgram, openProgram } from './windows-program.js';

/*
 * WINMEM-11: the real reader on Windows, through the koffi.node named by GAMESLATE_KOFFI_NODE (the
 * Windows CI job's own build, then the one in the tester's zip). A child Node, copied under an
 * emulator's name so the reader may open it, holds a buffer of random bytes; the reader lists it,
 * opens it, searches its memory for the bytes and reads them back, and sees it exit. No emulator
 * is needed. Elsewhere it doesn't run.
 */

const KOFFI = process.env.GAMESLATE_KOFFI_NODE;
const LIVE = KOFFI !== undefined && KOFFI !== '';

/* room for a loaded runner: copying node.exe and starting it */
const LIVE_TIMEOUT_MS = 120_000;
const WAIT = { timeout: 30_000, interval: 100 };
/* Windows keeps a program's folder busy for a moment after the program exits, so removing it can
 * fail with EPERM on a loaded runner (#103): retry for about 2.5 s */
const REMOVE_AFTER_EXIT = { recursive: true, force: true, maxRetries: 10, retryDelay: 250 };

const CHILD = `
const marker = Buffer.from(process.argv[1], 'hex');
globalThis.keep = marker;
process.stdout.write('ready\\n');
setInterval(() => {}, 1000);
`;

describe.runIf(LIVE)('the reader through koffi (GAMESLATE_KOFFI_NODE)', () => {
    it(
        "WINMEM-11: finds and reads a known buffer in a running emulator's memory, and sees it exit",
        async () => {
            if (process.platform !== 'win32' || !KOFFI) {
                throw new Error(
                    'GAMESLATE_KOFFI_NODE is for Windows: it names a Windows koffi.node',
                );
            }
            const k32 = loadKernel32(KOFFI);
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-koffi-live-'));
            const exe = path.join(dir, 'retroarch.exe');
            fs.copyFileSync(process.execPath, exe);
            const marker = crypto.randomBytes(64);
            const child = spawn(exe, ['-e', CHILD, marker.toString('hex')], {
                stdio: ['ignore', 'pipe', 'inherit'],
            });
            const exited = new Promise(resolve => child.once('exit', resolve));
            try {
                await new Promise<void>((resolve, reject) => {
                    child.stdout.once('data', () => resolve());
                    child.once('error', reject);
                });
                const entry = await vi.waitFor(() => {
                    const found = emulatorProcesses(k32, process.pid).find(
                        p => p.pid === child.pid,
                    );
                    if (!found) throw new Error('not listed yet');
                    return found;
                }, WAIT);
                expect(entry.exeName.toLowerCase()).toBe('retroarch.exe');
                const mem = WindowsProcessMemory.open(k32, entry);
                if (!(mem instanceof WindowsProcessMemory)) {
                    throw new Error(`Windows refused to open it (error ${mem.refused})`);
                }
                try {
                    const regions = mem.regions();
                    expect(regions.length).toBeGreaterThan(0);
                    const searches = new MemorySearches();
                    const job = () => memoryJob(mem, regions, marker);
                    searches.hits('live', job);
                    const hits = await vi.waitFor(() => {
                        const found = searches.hits('live', job);
                        if (found === 'pending') throw new Error('still searching');
                        return found;
                    }, WAIT);
                    expect(hits.length).toBeGreaterThan(0);
                    for (const hit of hits) {
                        expect(Buffer.from(mem.read(hit.at, marker.length) ?? [])).toEqual(marker);
                    }
                    expect(mem.running()).toBe(true);
                    child.kill();
                    await exited;
                    expect(mem.running()).toBe(false);
                } finally {
                    mem.close();
                }
            } finally {
                if (child.exitCode === null) child.kill();
                await exited;
                fs.rmSync(dir, REMOVE_AFTER_EXIT);
            }
        },
        LIVE_TIMEOUT_MS,
    );
});

describe.runIf(LIVE)('the OS layer through koffi (GAMESLATE_KOFFI_NODE)', () => {
    it('OSPROC-07: the same koffi.node bound twice reuses the first binding', () => {
        if (!KOFFI) throw new Error('GAMESLATE_KOFFI_NODE names a Windows koffi.node');
        expect(loadKernel32(KOFFI)).toBe(loadKernel32(KOFFI));
    });

    it(
        'OSPROC-08: lists, finds, opens and refuses real processes through Os.processes',
        async () => {
            if (process.platform !== 'win32' || !KOFFI) {
                throw new Error(
                    'GAMESLATE_KOFFI_NODE is for Windows: it names a Windows koffi.node',
                );
            }
            const { processes } = osFor('win32', { koffiPath: KOFFI });
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-os-live-'));
            const exe = path.join(dir, 'retroarch.exe');
            fs.copyFileSync(process.execPath, exe);
            const child = spawn(exe, ['-e', CHILD, 'aa'], { stdio: ['ignore', 'pipe', 'inherit'] });
            const exited = new Promise(resolve => child.once('exit', resolve));
            try {
                await new Promise<void>((resolve, reject) => {
                    child.stdout.once('data', () => resolve());
                    child.once('error', reject);
                });
                const entry = await vi.waitFor(() => {
                    const found = findProcesses(processes, p => p.pid === child.pid)[0];
                    if (!found) throw new Error('not listed yet');
                    return found;
                }, WAIT);
                expect(entry.exeName.toLowerCase()).toBe('retroarch.exe');
                expect(entry.parentPid).toBe(process.pid);
                expect(childrenOf(processes, process.pid).map(p => p.pid)).toContain(child.pid);
                expect(processes.parentPid(child.pid ?? 0)).toBe(process.pid);
                expect(processes.isRunning(child.pid ?? 0)).toBe(true);
                const opened = processes.openMemory(child.pid ?? 0);
                if ('refused' in opened) throw new Error(`refused (error ${opened.refused})`);
                try {
                    expect(opened.running()).toBe(true);
                    expect(opened.readableRegions().length).toBeGreaterThan(0);
                } finally {
                    opened.close();
                }
                /* this process, and an ordinary program, are never opened */
                expect(() => processes.openMemory(process.pid)).toThrow(/own process/);
                expect(() => processes.openMemory(4)).toThrow(/isn't an emulator/);
                child.kill();
                await exited;
                await vi.waitFor(() => {
                    if (processes.isRunning(child.pid ?? 0)) throw new Error('still listed');
                }, WAIT);
            } finally {
                if (child.exitCode === null) child.kill();
                await exited;
                fs.rmSync(dir, REMOVE_AFTER_EXIT);
            }
        },
        LIVE_TIMEOUT_MS,
    );
});

describe.runIf(LIVE)('a program identified through koffi (GAMESLATE_KOFFI_NODE)', () => {
    it('WINGAME-05: this very process, opened with the limited right, gives its own path and a start time', () => {
        if (process.platform !== 'win32' || !KOFFI) {
            throw new Error('GAMESLATE_KOFFI_NODE is for Windows: it names a Windows koffi.node');
        }
        const k32 = loadKernel32(KOFFI);
        const opened = openProgram(k32, process.pid);
        if ('refused' in opened) throw new Error(`refused (error ${opened.code})`);
        try {
            expect(opened.path.toLowerCase()).toBe(
                fs.realpathSync.native(process.execPath).toLowerCase(),
            );
            expect(opened.startTime).toBeGreaterThan(0n);
            /* the start time is the same each time it is asked */
            expect(k32.startTime(opened.handle)).toBe(opened.startTime);
        } finally {
            closeProgram(k32, opened);
        }
    });
});
