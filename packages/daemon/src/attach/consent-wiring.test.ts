import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf } from '../testing/consent.js';
import { daemonConsent } from './consent-wiring.js';
import { ReadingNow } from './reading-now.js';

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
