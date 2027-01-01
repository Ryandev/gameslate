import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf, UNDER_A_WRAPPER } from '../testing/consent.js';
import type { ConsentDesk, ExeRead } from './consent-desk.js';
import { daemonConsent } from './consent-wiring.js';
import type { KnownWrapper, ReadProcStat } from './launch-descent.js';
import { ReadingNow } from './reading-now.js';

/* the real desk as the daemon wires it, given a process table and the program files it may look at */
function withDesk(
    table: { wrappers: () => readonly KnownWrapper[]; readStat: ReadProcStat },
    read: (pid: number) => ExeRead,
    check: (desk: ConsentDesk) => void,
): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wiring-ns-'));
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
                exePathOf: read,
                ...table,
            }),
        );
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('SETTINGS-545: a process id the wrapper names is looked at only if it is the host’s', () => {
    it('SETTINGS-545: a pid that descends from no known wrapper is not looked at, and the question says the file is unseen', () => {
        const looked: number[] = [];
        /* pid 143 on the host is someone else's process, under a parent that is no wrapper */
        const table = {
            wrappers: UNDER_A_WRAPPER.wrappers,
            readStat: (pid: number) => ({ ppid: pid === 143 ? 77 : 1, startTime: 'x' }),
        };
        withDesk(
            table,
            pid => {
                looked.push(pid);
                return { kind: 'path', path: '/home/user/unrelated/tool' };
            },
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 143, buildId: 'b1' });
                const [prompt] = desk.stateFor({ canChange: false }).prompts;
                expect(prompt).toBeDefined();
                expect(prompt?.file).toBeNull();
                expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
                expect(JSON.stringify(prompt)).not.toContain('unrelated');
                expect(looked).toEqual([]);
            },
        );
    });

    it('SETTINGS-545: a pid under a known wrapper is named as before', () => {
        const looked: number[] = [];
        withDesk(
            UNDER_A_WRAPPER,
            pid => {
                looked.push(pid);
                return { kind: 'path', path: '/home/user/Games/game' };
            },
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 5, buildId: 'b1' });
                const [prompt] = desk.stateFor({ canChange: false }).prompts;
                expect(prompt).toBeDefined();
                expect(looked).toContain(5);
                expect(prompt?.warnings).not.toContainEqual({ kind: 'path-unseen' });
            },
        );
    });

    it('SETTINGS-545: with no wrapper known, nothing named is looked at', () => {
        withDesk(
            { wrappers: () => [], readStat: UNDER_A_WRAPPER.readStat },
            () => ({ kind: 'path', path: '/home/user/x' }),
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 5, buildId: 'b1' });
                const [prompt] = desk.stateFor({ canChange: false }).prompts;
                expect(prompt?.file).toBeNull();
                expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
            },
        );
    });

    it('SETTINGS-545: a pid never proved, with no such process here, is not looked at and the question says the file is unseen', () => {
        const looked: number[] = [];
        withDesk(
            { wrappers: UNDER_A_WRAPPER.wrappers, readStat: () => null },
            pid => {
                looked.push(pid);
                return { kind: 'gone' };
            },
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 143, buildId: 'b1' });
                const [prompt] = desk.stateFor({ canChange: false }).prompts;
                expect(prompt?.file).toBeNull();
                expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
                expect(looked).toEqual([]);
            },
        );
    });

    it('SETTINGS-545: a pid proved, then its wrapper gone or the program exited, keeps the File line shown', () => {
        let table: { wrappers: () => readonly { pid: number; startTime: string }[] } = {
            wrappers: UNDER_A_WRAPPER.wrappers,
        };
        let alive = true;
        const stat = (pid: number) =>
            alive ? { ppid: pid === 1000 ? 1 : 1000, startTime: 't' } : null;
        withDesk(
            { wrappers: () => table.wrappers(), readStat: pid => stat(pid) },
            () => (alive ? { kind: 'path', path: '/home/user/Games/game' } : { kind: 'gone' }),
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 5, buildId: 'b1' });
                const shown = desk.stateFor({ canChange: false }).prompts[0];
                expect(shown?.warnings).not.toContainEqual({ kind: 'path-unseen' });
                /* the wrapper's connection closes, the program lives */
                table = { wrappers: () => [] };
                desk.refresh();
                expect(desk.stateFor({ canChange: false }).prompts[0]).toEqual(shown);
                /* then the program exits */
                alive = false;
                desk.refresh();
                expect(desk.stateFor({ canChange: false }).prompts[0]).toEqual(shown);
            },
        );
    });

    it('SETTINGS-545: a process record the kernel would not write leaves the pid unlooked, and the question still comes', () => {
        const looked: number[] = [];
        withDesk(
            {
                wrappers: UNDER_A_WRAPPER.wrappers,
                readStat: () => {
                    throw new Error('malformed stat');
                },
            },
            pid => {
                looked.push(pid);
                return { kind: 'path', path: '/home/user/x' };
            },
            desk => {
                desk.fromWrapper({ gameId: 'g', program: 'soh.exe', pid: 5, buildId: 'b1' });
                const [prompt] = desk.stateFor({ canChange: false }).prompts;
                expect(prompt?.warnings).toContainEqual({ kind: 'path-unseen' });
                expect(looked).toEqual([]);
            },
        );
    });
});
