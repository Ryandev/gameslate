import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf } from '../testing/consent.js';
import createDebug from 'debug';
import { daemonConsent, exePathReader } from './consent-wiring.js';
import { ReadingNow } from './reading-now.js';

const failing = (code: string) => (): string => {
    throw Object.assign(new Error(`${code}: /home/user/secret-game`), { code });
};

describe('SETTINGS-368: the program file the OS will not give', () => {
    it('SETTINGS-368: EACCES and EPERM are refused, ENOENT and ESRCH are gone, a path is a path', () => {
        expect(exePathReader(failing('EACCES'))(1)).toEqual({ kind: 'refused' });
        expect(exePathReader(failing('EPERM'))(1)).toEqual({ kind: 'refused' });
        expect(exePathReader(failing('ENOENT'))(1)).toEqual({ kind: 'gone' });
        expect(exePathReader(failing('ESRCH'))(1)).toEqual({ kind: 'gone' });
        expect(exePathReader(() => '/g/x')(1)).toEqual({ kind: 'path', path: '/g/x' });
    });

    it('SETTINGS-368: any other failure is a bug and throws', () => {
        expect(() => exePathReader(failing('EIO'))(1)).toThrow(/EIO/);
        expect(() =>
            exePathReader(() => {
                throw new Error('plain');
            })(1),
        ).toThrow('plain');
    });

    it('SETTINGS-368: a refusal is journaled once per process id, with no path and no OS text', () => {
        const lines: string[] = [];
        const was = createDebug.log;
        createDebug.enable('gameslate:consent');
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
                exePathOf: () => ({ kind: 'gone' }),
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
