import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf, UNDER_A_WRAPPER } from '../testing/consent.js';
import createDebug from 'debug';
import { OsUnsupportedError } from '@mabelguide/sources';
import type { ConsentDesk, ExeRead } from './consent-desk.js';
import { daemonConsent, exePathReader } from './consent-wiring.js';
import { ReadingNow } from './reading-now.js';

const failing = (code: string) => (): string => {
    throw Object.assign(new Error(`${code}: /home/user/secret-game`), { code });
};

/* what Windows' OS layer does for every program: no errno, `OsUnsupportedError` */
const windowsRefuses = (): string => {
    throw new OsUnsupportedError('windows', 'exePath', 'it needs the process opened');
};

function journaled(run: () => void): string[] {
    const lines: string[] = [];
    const was = createDebug.log;
    createDebug.enable('mabel:consent');
    createDebug.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    try {
        run();
    } finally {
        createDebug.disable();
        createDebug.log = was;
    }
    return lines;
}

/* the real desk, wired as the daemon wires it, with `read` as the OS layer's look at a program file */
function withDesk(
    read: (pid: number) => ExeRead,
    check: (rig: { desk: ConsentDesk }) => void,
): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wiring-'));
    try {
        const manifests = [
            { manifest: manifestOf({ id: 'a', gameId: 'g', builds: [{ id: 'b1', name: 'One' }] }) },
            { manifest: manifestOf({ id: 'b', gameId: 'h', builds: [{ id: 'b1', name: 'One' }] }) },
        ];
        const control = {
            manifests: () => manifests,
            pcFolders: () => ({
                home: '/home/user',
                folders: [],
                steamLibraries: [],
                never: [],
                dropped: [],
                homePath: '/home/user',
                host: posixHost,
                buildFoldersProblem: null,
            }),
            loadedPlugins: () => ({ assets: new Map() }),
            answersAt: () => true,
        };
        const desk = daemonConsent(dir, {
            control: () => control as never,
            say: () => {},
            reading: new ReadingNow(() => 0),
            unread: () => {},
            changed: () => {},
            exePathOf: read,
            ...UNDER_A_WRAPPER,
        });
        check({ desk });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('SETTINGS-368: the program file the OS will not give', () => {
    it('SETTINGS-368: EACCES and EPERM are refused, ENOENT and ESRCH are gone, a path is a path', () => {
        expect(exePathReader(failing('EACCES'))(1)).toEqual({ kind: 'refused' });
        expect(exePathReader(failing('EPERM'))(1)).toEqual({ kind: 'refused' });
        expect(exePathReader(failing('ENOENT'))(1)).toEqual({ kind: 'gone' });
        expect(exePathReader(failing('ESRCH'))(1)).toEqual({ kind: 'gone' });
        expect(exePathReader(() => '/g/x')(1)).toEqual({ kind: 'path', path: '/g/x' });
    });

    it('SETTINGS-368: any other failure to read the path is refused, never thrown', () => {
        expect(exePathReader(failing('EIO'))(1)).toEqual({ kind: 'refused' });
        expect(
            exePathReader(() => {
                throw new Error('plain');
            })(1),
        ).toEqual({ kind: 'refused' });
        expect(exePathReader(windowsRefuses)(1)).toEqual({ kind: 'refused' });
    });

    it('SETTINGS-368: an unexpected failure is journaled once per process id, with its code and no OS text', () => {
        const lines = journaled(() => {
            const read = exePathReader(failing('EIO'));
            read(7);
            read(7);
        });
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('EIO');
        expect(lines[0]).not.toMatch(/secret-game/);
    });

    it('SETTINGS-368: a process id seen gone is journaled afresh when a refused one reuses it', () => {
        let code = 'EACCES';
        const lines = journaled(() => {
            const flip = exePathReader(() => {
                throw Object.assign(new Error('x'), { code });
            });
            flip(7);
            code = 'ESRCH';
            expect(flip(7)).toEqual({ kind: 'gone' });
            code = 'EACCES';
            flip(7);
        });
        expect(lines).toHaveLength(2);
    });

    it('SETTINGS-368: the record of journaled process ids stays small', () => {
        const lines = journaled(() => {
            const read = exePathReader(failing('EACCES'));
            for (let pid = 1; pid <= 300; pid++) read(pid);
            read(1);
        });
        /* one line each, and the first id again after the record was emptied at its cap */
        expect(lines).toHaveLength(301);
    });

    it('SETTINGS-368: a launch wrapper whose program file the OS layer cannot give still has its question, with the fixed sentence', () => {
        withDesk(exePathReader(windowsRefuses), ({ desk }) => {
            desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 2, buildId: 'b1' });
            const [prompt] = desk.stateFor({ canChange: false }).prompts;
            expect(prompt?.file).toBeNull();
            expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
            expect(JSON.stringify(prompt)).not.toMatch(/needs the process opened/);
        });
    });

    it('SETTINGS-368: a refresh with one such program still settles the others and tells the screens', () => {
        let broken = false;
        const read = exePathReader(pid => {
            if (pid === 5 && broken) throw new Error('no code');
            return `/home/user/Games/${pid}/game`;
        });
        withDesk(read, ({ desk }) => {
            const sent: string[] = [];
            desk.fromWrapper({ gameId: 'g', program: 'a', pid: 5, buildId: 'b1' });
            desk.fromWrapper({ gameId: 'h', program: 'b', pid: 6, buildId: 'b1' });
            desk.open({ canChange: true, send: text => void sent.push(text) });
            const before = sent.length;
            broken = true;
            desk.refresh();
            expect(sent.length).toBeGreaterThan(before);
            const prompts = desk.stateFor({ canChange: true }).prompts;
            expect(prompts.map(p => p.game.id).sort()).toEqual(['g', 'h']);
            const kinds = (id: string) =>
                prompts.find(p => p.game.id === id)?.warnings.map(w => w.kind);
            expect(kinds('g')).toContain('path-unseen');
            expect(kinds('h')).not.toContain('path-unseen');
        });
    });

    it('SETTINGS-368: a refusal is journaled once per process id, with no path and no OS text', () => {
        const lines: string[] = [];
        const was = createDebug.log;
        createDebug.enable('mabel:consent');
        createDebug.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
        try {
            const read = exePathReader(failing('EACCES'));
            read(7);
            read(7);
            read(8);
        } finally {
            createDebug.disable();
            createDebug.log = was;
        }
        expect(lines).toHaveLength(2);
        expect(lines.join('\n')).not.toMatch(/secret-game|EACCES/);
        expect(lines[0]).toContain('7');
        expect(lines[1]).toContain('8');
    });
});

describe('WINGAME-13: reading now lists a PC game only when its reader has the memory open', () => {
    it('WINGAME-13: the yes for a program found running lists nothing, a launch wrapper’s game is listed', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wiring-'));
        try {
            const reading = new ReadingNow(() => 0);
            const manifest = manifestOf({ id: 'a', builds: [{ id: 'b1', name: 'One' }] });
            const control = {
                manifests: () => [{ manifest }],
                pcFolders: () => ({
                    home: '/home/user',
                    folders: [],
                    steamLibraries: [],
                    never: [],
                    dropped: [],
                    homePath: '/home/user',
                    host: posixHost,
                    buildFoldersProblem: null,
                }),
                loadedPlugins: () => ({ assets: new Map() }),
                answersAt: () => true,
            };
            const desk = daemonConsent(dir, {
                control: () => control as never,
                say: () => {},
                reading,
                unread: () => {},
                changed: () => {},
                exePathOf: () => ({ kind: 'gone' }),
                ...UNDER_A_WRAPPER,
            });
            const base = { gameId: 'g', program: 'soh.exe', pid: 1, buildId: 'b1' };
            desk.fromProgram({ ...base, run: { startTime: '1', path: '/home/user/soh.exe' } });
            const prompt = desk.stateFor({ canChange: true }).prompts[0];
            desk.answer(prompt?.promptId ?? '', 'allow');
            /* the reader lists it once the program's memory is open (program-attach.test.ts) */
            expect(reading.list()).toEqual([]);
            desk.fromWrapper({ ...base, pid: 2 });
            desk.answer(desk.stateFor({ canChange: true }).prompts[0]?.promptId ?? '', 'allow');
            expect(reading.list().map(r => r.how)).toEqual(['launch wrapper']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
