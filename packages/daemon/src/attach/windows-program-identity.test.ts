import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Kernel32 } from '@gameslate/sources';
import { fakePe } from '../../../sources/src/testing/fake-pe.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { identifyProgram } from './windows-program-identity.js';
import type { PathContext } from './windows-program-gate.js';
import type { WindowsProgram } from './windows-programs.js';

const HOME = 'C:\\Users\\Bob';
const BUILD = '8a9aa6d976cb69489e87c4330cf86369';
const real = fakePe(BUILD);
const entry = {
    exeName: 'soh.exe',
    buildId: BUILD,
    sha256: createHash('sha256').update(real).digest('hex'),
} as WindowsProgram;
const ctx: PathContext = {
    pc: gameFolderRoots(
        HOME,
        () => {},
        windowsHost({}, fakeDisk({ folders: [`${HOME}\\Games\\SoH`, 'C:\\Windows\\System32'] })),
    ),
    ownNode: 'c:\\gameslate\\node.exe',
};
const candidate = { process: { pid: 77, parentPid: 1, exeName: 'soh.exe' }, entries: [entry] };

/* kernel32 for one process; a read of its memory fails the test: nothing is read before Allow */
function k32Of(path: string, refuse?: number) {
    const log = { opened: [] as number[], closed: [] as bigint[] };
    const k32: Kernel32 = {
        listProcesses: () => [],
        openProcess: access => {
            log.opened.push(access);
            return refuse === undefined ? 0x55n : 0n;
        },
        queryRegion: () => {
            throw new Error('a region was asked for before Allow');
        },
        readMemory: () => {
            throw new Error('memory was read before Allow');
        },
        exitCode: () => 259,
        imagePath: () => path,
        startTime: () => 133_000_000_000_000_000n,
        closeHandle: h => void log.closed.push(h),
        lastError: () => refuse ?? 0,
    };
    return { k32, log };
}
const file = `${HOME}\\Games\\SoH\\soh.exe`;
const serve = (bytes: Buffer) => () => bytes;

describe('WINGAME-05, WINGAME-06: a listed program is identified without the right to read it', () => {
    it('WINGAME-05: the listed build is identified with the limited right only, and its handle stays open', () => {
        const { k32, log } = k32Of(file);
        const r = identifyProgram(k32, candidate, ctx, serve(real));
        expect(r).toMatchObject({
            identified: { program: { pid: 77, path: file }, entry: { exeName: 'soh.exe' } },
        });
        expect(log.opened).toEqual([0x1000]);
        expect(log.closed).toEqual([]);
    });

    it.each([
        ['a patched copy with the listed build id', fakePe(BUILD, 9), { kind: 'file-differs' }],
        [
            'another build',
            fakePe('00112233445566778899aabbccddeeff'),
            { kind: 'build-unlisted', buildId: '00112233445566778899aabbccddeeff' },
        ],
        ['a file that is no program', Buffer.from('MZ'), { kind: 'build-unlisted', buildId: null }],
    ])(
        'WINGAME-06: %s is not identified, never opened for reading, and the handle is closed',
        (_n, bytes, not) => {
            const { k32, log } = k32Of(file);
            const r = identifyProgram(k32, candidate, ctx, serve(bytes));
            expect(r).toEqual({ not });
            expect(log.opened).toEqual([0x1000]);
            expect(log.closed).toEqual([0x55n]);
            expect(JSON.stringify(r)).not.toContain(entry.sha256);
        },
    );

    it('WINGAME-04: a refused path never reaches the file: it is not read and the handle is closed', () => {
        const { k32, log } = k32Of('C:\\Windows\\System32\\soh.exe');
        const r = identifyProgram(k32, candidate, ctx, () => {
            throw new Error('the file was read');
        });
        expect(r).toMatchObject({ not: { kind: 'path-refused' } });
        expect(log.closed).toEqual([0x55n]);
    });

    it("WINGAME-05: a file that can't be read is refused, and Windows refusing the open is passed on", () => {
        const unreadable = () => ({ success: false as const, kind: 'unreadable' as const });
        const a = k32Of(file);
        expect(identifyProgram(a.k32, candidate, ctx, unreadable)).toEqual({
            not: { kind: 'file-unreadable' },
        });
        expect(a.log.closed).toEqual([0x55n]);
        const b = k32Of(file, 5);
        expect(identifyProgram(b.k32, candidate, ctx)).toEqual({
            not: { kind: 'not-opened', refused: 'access-denied', code: 5 },
        });
    });
});
