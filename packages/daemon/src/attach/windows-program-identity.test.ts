import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { programOpener } from '@gameslate/sources';
import { fakePe } from '../../../sources/src/testing/fake-pe.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { openIdentified } from './windows-game-open.js';
import { Identified, identifyProgram } from './windows-program-identity.js';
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
        windowsHost(
            {},
            fakeDisk({
                folders: [`${HOME}\\Games\\SoH`, 'C:\\Windows\\System32', 'D:\\Card\\games'],
                links: {
                    [`${HOME}\\Games\\SoH\\bad.exe`]: 'C:\\Windows\\System32\\evil.exe',
                    [`${HOME}\\Games\\SoH\\good.exe`]: 'D:\\Card\\games\\soh.exe',
                },
            }),
        ),
    ),
    ownNode: 'c:\\gameslate\\node.exe',
};
const candidate = { process: { pid: 77, parentPid: 1, exeName: 'soh.exe' }, entries: [entry] };

/* kernel32 for one process; a read of its memory fails the test: nothing is read before Allow */
type K32 = Parameters<typeof programOpener>[0];
function k32Of(path: string, refuse?: number) {
    const log = { opened: [] as number[], closed: [] as bigint[] };
    const k32: K32 = {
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
        const r = identifyProgram(programOpener(k32), candidate, ctx, serve(real));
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
            const r = identifyProgram(programOpener(k32), candidate, ctx, serve(bytes));
            expect(r).toEqual({ not });
            expect(log.opened).toEqual([0x1000]);
            expect(log.closed).toEqual([0x55n]);
            expect(JSON.stringify(r)).not.toContain(entry.sha256);
        },
    );

    it('WINGAME-04: a refused path never reaches the file: it is not read and the handle is closed', () => {
        const { k32, log } = k32Of('C:\\Windows\\System32\\soh.exe');
        const r = identifyProgram(programOpener(k32), candidate, ctx, () => {
            throw new Error('the file was read');
        });
        expect(r).toMatchObject({ not: { kind: 'path-refused' } });
        expect(log.closed).toEqual([0x55n]);
    });

    it("WINGAME-05: a file that can't be read is refused, and Windows refusing the open is passed on", () => {
        const unreadable = () => ({ success: false as const, kind: 'unreadable' as const });
        const a = k32Of(file);
        expect(identifyProgram(programOpener(a.k32), candidate, ctx, unreadable)).toEqual({
            not: { kind: 'file-unreadable' },
        });
        expect(a.log.closed).toEqual([0x55n]);
        const b = k32Of(file, 5);
        expect(identifyProgram(programOpener(b.k32), candidate, ctx)).toEqual({
            not: { kind: 'not-opened', refused: 'access-denied', code: 5 },
        });
    });

    it('WINGAME-04: a file named like the program that is a link into a refused place is refused, and never opened', () => {
        const { k32, log } = k32Of(`${HOME}\\Games\\SoH\\bad.exe`);
        const r = identifyProgram(programOpener(k32), candidate, ctx, () => {
            throw new Error('the file was read');
        });
        expect(r).toMatchObject({ not: { kind: 'path-refused' } });
        expect(log.closed).toEqual([0x55n]);
    });

    it('WINGAME-05: a process whose file has another name than the listed one is refused before its file is opened', () => {
        const { k32, log } = k32Of(`${HOME}\\Games\\SoH\\notepad.exe`);
        const r = identifyProgram(programOpener(k32), candidate, ctx, () => {
            throw new Error('the file was read');
        });
        expect(r).toEqual({ not: { kind: 'name-differs' } });
        expect(log.closed).toEqual([0x55n]);
        /* in any letter case it is the listed name */
        const same = k32Of(`${HOME}\\Games\\SoH\\SOH.EXE`);
        expect(
            identifyProgram(programOpener(same.k32), candidate, ctx, serve(real)),
        ).toHaveProperty('identified');
    });

    it('WINGAME-05: a share’s path reaches the gate and says so, rather than "failed"', () => {
        const { k32, log } = k32Of('\\\\pc\\share\\soh.exe');
        const r = identifyProgram(programOpener(k32), candidate, ctx, serve(real));
        expect(r).toMatchObject({
            not: { kind: 'path-refused', reason: expect.stringMatching(/share/) },
        });
        expect(log.closed).toEqual([0x55n]);
    });

    it('WINGAME-05: the handle is closed when reading or parsing the file throws, and the throw goes on', () => {
        const { k32, log } = k32Of(file);
        expect(() =>
            identifyProgram(programOpener(k32), candidate, ctx, () => {
                throw new Error('the parser fell over');
            }),
        ).toThrow(/fell over/);
        expect(log.closed).toEqual([0x55n]);
    });

    it('WINGAME-04: the file that is opened is the one that was judged: a link is followed once, and that path is read', () => {
        const { k32 } = k32Of(`${HOME}\\Games\\SoH\\good.exe`);
        const opened: string[] = [];
        const r = identifyProgram(programOpener(k32), { ...candidate }, ctx, file => {
            opened.push(file);
            return real;
        });
        expect(opened).toEqual(['D:\\Card\\games\\soh.exe']);
        expect(r).toMatchObject({ identified: { program: { path: 'D:\\Card\\games\\soh.exe' } } });
    });

    it('WINGAME-05: an Identified is made only by identifying, and the opener is given its run, nothing else', () => {
        const { k32 } = k32Of(file);
        const r = identifyProgram(programOpener(k32), candidate, ctx, serve(real));
        if (!('identified' in r)) throw new Error('not identified');
        const asked: unknown[] = [];
        const refused = openIdentified(run => (asked.push(run), { refused: 'gone' }), r.identified);
        expect(refused).toEqual({ refused: 'gone' });
        expect(asked).toEqual([
            { pid: 77, startTime: 133_000_000_000_000_000n, buildId: BUILD, path: file },
        ]);
        const { program, entry } = r.identified;
        expect(() => {
            // @ts-expect-error the constructor is private to the identification
            void new Identified(Symbol('x'), program, entry);
        }).toThrow(/identifyProgram only/);
    });

    it('WINGAME-05: an object shaped like an Identified is never opened for reading', () => {
        const { k32 } = k32Of(file);
        const r = identifyProgram(programOpener(k32), candidate, ctx, serve(real));
        if (!('identified' in r)) throw new Error('not identified');
        const { program, entry } = r.identified;
        const asked: unknown[] = [];
        const open = (run: unknown) => (asked.push(run), { refused: 'gone' as const });
        // @ts-expect-error a plain object is not an Identified
        expect(() => openIdentified(open, { program, entry })).toThrow(/only an identified/);
        expect(() =>
            // @ts-expect-error a spread copy of one is not one either
            openIdentified(open, { ...r.identified }),
        ).toThrow(/only an identified/);
        expect(asked).toEqual([]);
    });
});

describe('WINGAME-04: the stored path is the resolved one, whatever way the game was started', () => {
    const long = `${HOME}\\Games\\SoH\\soh.exe`;
    const diskCtx: PathContext = {
        ...ctx,
        pc: gameFolderRoots(
            HOME,
            () => {},
            windowsHost(
                {},
                fakeDisk({
                    folders: [`${HOME}\\Games\\SoH`, `${HOME}\\Downloads`],
                    files: [long],
                    links: { [`${HOME}\\Downloads\\Junction`]: `${HOME}\\Games\\SoH` },
                    shortNames: { [`${HOME}\\Games\\SOHXXX~1`]: `${HOME}\\Games\\SoH` },
                }),
            ),
        ),
    };
    it.each([
        ['a junction', `${HOME}\\Downloads\\Junction\\soh.exe`],
        ['a short (8.3) name', `${HOME}\\Games\\SOHXXX~1\\soh.exe`],
        ['another letter case', 'c:\\users\\bob\\games\\soh\\SOH.EXE'],
    ])('started through %s, the stored path is the real one', (_n, started) => {
        const { k32 } = k32Of(started);
        const r = identifyProgram(programOpener(k32), candidate, diskCtx, serve(real));
        if (!('identified' in r)) throw new Error(`not identified: ${JSON.stringify(r)}`);
        expect(r.identified.program.path).toBe(long);
    });
});
