import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fakePe } from '../../testing/fake-pe.js';
import type { Kernel32 } from './windows-memory.js';
import {
    checkProgramFile,
    openProgram,
    PROCESS_QUERY_LIMITED_INFORMATION,
} from './windows-program.js';

const BUILD = '8a9aa6d976cb69489e87c4330cf86369';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/* kernel32 as a test describes one process: every call it makes is recorded */
function k32Of(opts: { path?: string | null; start?: bigint | null; refuse?: number }) {
    const calls = { opened: [] as number[], closed: [] as bigint[] };
    const k32: Kernel32 = {
        listProcesses: () => [],
        openProcess: access => {
            calls.opened.push(access);
            return opts.refuse === undefined ? 0x77n : 0n;
        },
        queryRegion: () => null,
        readMemory: () => {
            throw new Error('the program was read before the player said yes');
        },
        exitCode: () => null,
        imagePath: () => (opts.path === undefined ? 'C:\\Games\\soh.exe' : opts.path),
        startTime: () => (opts.start === undefined ? 133_000_000_000_000_000n : opts.start),
        closeHandle: h => void calls.closed.push(h),
        lastError: () => opts.refuse ?? 0,
    };
    return { k32, calls };
}

describe('WINGAME-05: a program is opened to be told apart, not to be read', () => {
    it('WINGAME-05: it asks for the limited query right alone, and gives the path and start time', () => {
        const { k32, calls } = k32Of({});
        const opened = openProgram(k32, 4242);
        expect(opened).toMatchObject({
            pid: 4242,
            path: 'C:\\Games\\soh.exe',
            startTime: 133_000_000_000_000_000n,
        });
        expect(opened).not.toHaveProperty('handle');
        expect(calls.opened).toEqual([PROCESS_QUERY_LIMITED_INFORMATION]);
        expect(PROCESS_QUERY_LIMITED_INFORMATION & (0x0010 | 0x0400)).toBe(0);
        if ('refused' in opened) throw new Error('refused');
        opened.close();
        expect(calls.closed).toEqual([0x77n]);
    });

    it.each([
        [5, 'access-denied'],
        [87, 'gone'],
        [2, 'failed'],
    ])('WINGAME-05: Windows refusing with %i is %s, and nothing stays open', (code, refused) => {
        const { k32, calls } = k32Of({ refuse: code });
        expect(openProgram(k32, 1)).toEqual({ refused, code });
        expect(calls.closed).toEqual([]);
    });

    it.each([
        ['no path', { path: null }],
        ['a relative path', { path: 'soh.exe' }],
        ['a path with a control character', { path: 'C:\\Games\\so\u0007h.exe' }],
        ['a path past the long-path limit', { path: `C:\\${'a'.repeat(32800)}` }],
        ['no start time', { start: null }],
        ['a start time of nothing', { start: 0n }],
    ])('WINGAME-05: %s is refused and the handle closed', (_name, opts) => {
        const { k32, calls } = k32Of(opts);
        expect(openProgram(k32, 1)).toMatchObject({ refused: 'failed' });
        expect(calls.closed).toEqual([0x77n]);
    });

    it('WINGAME-05: a share’s path is handed on, for the gate to refuse with its own words', () => {
        const { k32 } = k32Of({ path: '\\\\pc\\share\\soh.exe' });
        expect(openProgram(k32, 1)).toMatchObject({ path: '\\\\pc\\share\\soh.exe' });
    });

    it('WINGAME-05: the error code is the failing call’s own, read before anything else is called', () => {
        const { k32 } = k32Of({ path: null });
        let code = 1920;
        k32.lastError = () => code;
        k32.closeHandle = () => void (code = 0);
        expect(openProgram(k32, 1)).toEqual({ refused: 'failed', code: 1920 });
        const none = k32Of({ start: null });
        let again = 31;
        none.k32.lastError = () => again;
        none.k32.closeHandle = () => void (again = 0);
        expect(openProgram(none.k32, 1)).toEqual({ refused: 'failed', code: 31 });
    });

    it('WINGAME-05: a rejected path or a start time of nothing gives no code at all', () => {
        expect(openProgram(k32Of({ path: 'soh.exe' }).k32, 1)).toEqual({ refused: 'failed' });
        expect(openProgram(k32Of({ start: 0n }).k32, 1)).toEqual({ refused: 'failed' });
    });

    it('WINGAME-05: a handle is closed when a call after the open throws, and the throw goes on', () => {
        const { k32, calls } = k32Of({});
        k32.startTime = () => {
            throw new Error('koffi gave an odd answer');
        };
        expect(() => openProgram(k32, 1)).toThrow(/odd answer/);
        expect(calls.closed).toEqual([0x77n]);
    });
});

describe('WINGAME-05, WINGAME-06: the file is the build that was checked', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-program-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
    const write = (name: string, bytes: Buffer) => {
        const file = path.join(dir, name);
        fs.writeFileSync(file, bytes);
        return file;
    };
    const real = fakePe(BUILD);
    const entries = [{ buildId: BUILD, sha256: sha(real), exeName: 'soh.exe' }];

    it('WINGAME-05: the build id and the sha256 both match: the entry comes back', () => {
        expect(checkProgramFile(write('a.exe', real), entries)).toEqual({
            success: true,
            kind: 'matched',
            value: entries[0],
        });
    });

    it('WINGAME-06: the listed build id with one byte changed is refused, and no hash is in the result', () => {
        const verdict = checkProgramFile(write('b.exe', fakePe(BUILD, 1)), entries);
        expect(verdict).toEqual({ success: false, kind: 'file-differs' });
        const text = JSON.stringify(verdict);
        expect(text).not.toContain(sha(real));
        expect(text).not.toContain(sha(fakePe(BUILD, 1)));
    });

    it('WINGAME-06: a build id the list lacks is said, with that id (the unchecked-version screen)', () => {
        const other = '00112233445566778899aabbccddeeff';
        expect(checkProgramFile(write('c.exe', fakePe(other)), entries)).toEqual({
            success: false,
            kind: 'build-unlisted',
            buildId: other,
        });
    });

    it('WINGAME-06: a file that is no program has no build id, and is not listed', () => {
        expect(checkProgramFile(write('d.exe', Buffer.from('MZ not really')), entries)).toEqual({
            success: false,
            kind: 'build-unlisted',
            buildId: null,
        });
    });

    it('WINGAME-05: a file that is not there, or that is far too large, is never identified', () => {
        const missing = checkProgramFile(path.join(dir, 'nothing.exe'), entries);
        expect(missing).toMatchObject({ success: false, kind: 'unreadable' });
        const huge = path.join(dir, 'huge.exe');
        fs.writeFileSync(huge, '');
        fs.truncateSync(huge, 65 * 1024 * 1024);
        expect(checkProgramFile(huge, entries)).toEqual({ success: false, kind: 'too-large' });
    });
});
