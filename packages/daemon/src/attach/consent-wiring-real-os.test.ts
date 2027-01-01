import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Sources from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf, UNDER_A_WRAPPER } from '../testing/consent.js';
import { daemonConsent } from './consent-wiring.js';
import { ReadingNow } from './reading-now.js';

/* The only thing this file replaces is the OS layer's own refusal of a program's path: the desk, the
 * wiring and `exePathReader` are the real ones, and `exePathOf` is not given (SETTINGS-542). */
const refusal = vi.hoisted(() => ({ code: 'EACCES' }));
vi.mock('@mabelguide/sources', async importOriginal => {
    const real = await importOriginal<typeof Sources>();
    const linux = real.osFor('linux');
    return {
        ...real,
        currentOs: () => ({
            ...linux,
            processes: {
                ...linux.processes,
                exePath: () => {
                    throw Object.assign(new Error('refused: /home/user/secret-game'), {
                        code: refusal.code,
                    });
                },
            },
        }),
    };
});

function ask(check: (desk: ReturnType<typeof daemonConsent>) => void): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wiring-real-'));
    try {
        const manifests = [
            { manifest: manifestOf({ id: 'a', gameId: 'g', builds: [{ id: 'b1', name: 'One' }] }) },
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
        check(
            daemonConsent(dir, {
                control: () => control as never,
                say: () => {},
                reading: new ReadingNow(() => 0),
                unread: () => {},
                changed: () => {},
                ...UNDER_A_WRAPPER,
            }),
        );
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('SETTINGS-542: the daemon’s own look at a program’s file, as it is wired', () => {
    it('SETTINGS-542: an OS that refuses the path asks with the unseen-file sentence, and no OS text', () => {
        refusal.code = 'EACCES';
        ask(desk => {
            desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 2, buildId: 'b1' });
            const [prompt] = desk.stateFor({ canChange: true }).prompts;
            expect(prompt?.file).toBeNull();
            expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
            expect(JSON.stringify(prompt)).not.toMatch(/secret-game/);
        });
    });

    it('SETTINGS-542: an OS that says the process has gone asks with no such sentence', () => {
        refusal.code = 'ESRCH';
        ask(desk => {
            desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 2, buildId: 'b1' });
            const [prompt] = desk.stateFor({ canChange: true }).prompts;
            expect(prompt?.warnings).not.toContainEqual({ kind: 'path-unseen' });
        });
    });
});
