import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    folderResolver,
    gameFolderRoots,
    linkTarget,
    nameOnScreen,
} from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { snapshotFiles } from './file-snapshot.js';
import { LegacyFiles } from './legacy-mirror.js';
import { FOLDER_BLOCKED, ReadingBlocks } from './reading-blocks.js';
import { PermissionWriter, type PermissionHost } from './permission-writes.js';

/* a folder the player blocked stays blocked after the daemon restarts, though the name the cog
 * offered it by changes at each start (GAMEDIR-44, GAMEDIR-30) */

let home = '';
let cfg = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-blocked-restart-')));
    cfg = path.join(home, 'cfg');
    fs.mkdirSync(cfg);
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const dirA = () => path.join(home, 'Games', 'a');
const dirB = () => path.join(home, 'Games', 'b');
const agree = (...dirs: string[]) => {
    for (const d of dirs) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(
        path.join(cfg, 'game-folders.json'),
        JSON.stringify({ agreed: { 'demo/g': dirs }, declined: {} }),
    );
};
/* the daemon's name for a folder before names were salted */
const unsalted = (dir: string) =>
    `@${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 16)}`;
const blocksFile = () => fs.readFileSync(path.join(cfg, 'reading-blocks.json'), 'utf8');

/* one start of the daemon: new RunningFolders (a new salt) and new stores on the same config folder */
function start(named?: readonly string[]) {
    const running = new RunningFolders(
        cfg,
        () => {},
        () => ({ exePath: () => '/nowhere/none', environment: () => '' }),
    );
    const pc = gameFolderRoots(home, () => {}, undefined, running);
    const blocks = new ReadingBlocks(cfg, () => {});
    const offers = () => named ?? [dirA(), dirB()].map(d => running.aliasOf(d));
    const host: PermissionHost = {
        blocks,
        desk: undefined,
        offered: id => (id === 'g' ? { pluginId: 'demo', hasMaps: true } : null),
        foldersOf: id => (id === 'g' ? offers() : []),
        loadedGames: () => [{ pluginId: 'demo', gameIds: ['g'] }],
        resolveFolder: folderResolver(pc),
        nameOnScreen: d => nameOnScreen(d, pc),
        linkTarget: f => linkTarget(f, pc),
        foldersKnown: () => true,
        forgetFolders: undefined,
        foldersProblem: () => running.problem(),
        snapshot: () =>
            snapshotFiles(cfg, ['game-folders.json', 'permissions.json', 'reading-blocks.json']),
        legacy: new LegacyFiles(cfg, () => {}),
        changed: () => {},
        log: () => {},
    };
    const problem = (dir: string) => blocks.folderProblem(running.aliasOf(dir), folderResolver(pc));
    const isOff = (name: string) => blocks.folderProblem(name, folderResolver(pc)) !== null;
    return { running, blocks, writer: new PermissionWriter(host), problem, isOff };
}

describe('GAMEDIR-44: a blocked folder stays blocked after a restart', () => {
    it('GAMEDIR-44: blocked by its alias, it is still blocked under the next start alias, and the file holds no alias', () => {
        agree(dirA());
        const first = start();
        expect(first.writer.setFolder('g', first.running.aliasOf(dirA()), false)).toBeNull();
        expect(first.problem(dirA())).toBe(FOLDER_BLOCKED);
        const second = start();
        expect(second.running.aliasOf(dirA())).not.toBe(first.running.aliasOf(dirA()));
        expect(second.problem(dirA())).toBe(FOLDER_BLOCKED);
        expect(blocksFile()).not.toContain('"@');
    });

    it('GAMEDIR-44: a block an older build saved under the unsalted alias still holds, and switching the folder on clears it', () => {
        agree(dirA());
        fs.writeFileSync(
            path.join(cfg, 'reading-blocks.json'),
            JSON.stringify({ games: [], folders: [unsalted(dirA())] }),
        );
        const now = start();
        expect(now.problem(dirA())).toBe(FOLDER_BLOCKED);
        expect(now.writer.setFolder('g', now.running.aliasOf(dirA()), true)).toBeNull();
        expect(now.problem(dirA())).toBeNull();
        expect(blocksFile()).not.toContain(unsalted(dirA()));
    });

    it('GAMEDIR-44: after a restart the folder can be switched on, then blocked again, by the new alias', () => {
        agree(dirA());
        const first = start();
        first.writer.setFolder('g', first.running.aliasOf(dirA()), false);
        const second = start();
        expect(second.writer.setFolder('g', second.running.aliasOf(dirA()), true)).toBeNull();
        expect(second.problem(dirA())).toBeNull();
        const third = start();
        expect(third.problem(dirA())).toBeNull();
        expect(third.writer.setFolder('g', third.running.aliasOf(dirA()), false)).toBeNull();
        expect(start().problem(dirA())).toBe(FOLDER_BLOCKED);
    });

    it('GAMEDIR-44: the old maps switch off, then one folder on, leaves the other blocked after a restart', () => {
        agree(dirA(), dirB());
        const first = start();
        expect(first.writer.setPluginMaps('demo', ['g'], false)).toBeNull();
        expect(first.writer.setFolder('g', first.running.aliasOf(dirA()), true)).toBeNull();
        const second = start();
        expect(second.problem(dirA())).toBeNull();
        expect(second.problem(dirB())).toBe(FOLDER_BLOCKED);
        expect(blocksFile()).not.toContain('"@');
    });
});

describe('SETTINGS-297: a folder switched off by a link’s name stays off when the link goes', () => {
    const LINK = '~/Games/link';
    const OWN = '~/Games/a';
    const link = () => path.join(home, 'Games', 'link');
    const linked = () => {
        fs.mkdirSync(dirA(), { recursive: true });
        fs.symlinkSync(dirA(), link());
    };
    const savedFolders = () => (JSON.parse(blocksFile()) as { folders: string[] }).folders;

    it('SETTINGS-297: off by the link, then the link removed, or moved to another folder: the folder is still off', () => {
        linked();
        const first = start([LINK, OWN]);
        expect(first.writer.setFolder('g', LINK, false)).toBeNull();
        expect(first.isOff(OWN)).toBe(true);
        fs.unlinkSync(link());
        expect(start([OWN]).isOff(OWN)).toBe(true);
        fs.mkdirSync(dirB());
        fs.symlinkSync(dirB(), link());
        expect(start([LINK, OWN]).isOff(OWN)).toBe(true);
        expect(start([LINK, OWN]).isOff(LINK)).toBe(true);
    });

    it.each([LINK, OWN])('SETTINGS-297: switched on by %s, both names are cleared', name => {
        linked();
        const now = start([LINK, OWN]);
        expect(now.writer.setFolder('g', LINK, false)).toBeNull();
        expect(savedFolders()).toEqual([LINK, dirA()]);
        expect(now.writer.setFolder('g', name, true)).toBeNull();
        expect(savedFolders()).toEqual([]);
        expect([LINK, OWN].map(now.isOff)).toEqual([false, false]);
    });

    it('SETTINGS-297: a block saved before, under the link’s name alone, still holds and is cleared by either', () => {
        linked();
        for (const name of [LINK, OWN]) {
            fs.writeFileSync(
                path.join(cfg, 'reading-blocks.json'),
                JSON.stringify({ games: [], folders: [LINK] }),
            );
            const now = start([LINK, OWN]);
            expect([LINK, OWN].map(now.isOff)).toEqual([true, true]);
            expect(now.writer.setFolder('g', name, true)).toBeNull();
            expect(savedFolders()).toEqual([]);
        }
    });

    it('SETTINGS-297: a folder that is no link is saved once, by the name on the page', () => {
        fs.mkdirSync(dirA(), { recursive: true });
        expect(start([OWN]).writer.setFolder('g', OWN, false)).toBeNull();
        expect(savedFolders()).toEqual([OWN]);
    });

    it('SETTINGS-297: a home folder that is itself a link makes no name in it a link', () => {
        fs.mkdirSync(dirA(), { recursive: true });
        const other = `${home}-link`;
        fs.symlinkSync(home, other);
        try {
            const pc = gameFolderRoots(other, () => {}, undefined, start().running);
            expect(linkTarget(OWN, pc)).toBeNull();
            fs.symlinkSync(dirA(), link());
            expect(linkTarget(LINK, pc)).toBe(dirA());
        } finally {
            fs.unlinkSync(other);
        }
    });

    it('SETTINGS-297: the old maps switch off saves a linked folder under both names too', () => {
        linked();
        fs.writeFileSync(
            path.join(cfg, 'plugins.json'),
            JSON.stringify({ off: { demo: ['assets'] } }),
        );
        expect(start([LINK]).writer.reconcile(false)).toBeNull();
        expect(savedFolders()).toEqual([LINK, dirA()]);
    });
});

describe('SETTINGS-297: a folder switched off by a link’s name before its real path was saved beside it', () => {
    it('SETTINGS-297: gets its real path when the plugins load, so it stays off when the link goes', () => {
        const [link, real] = [path.join(home, 'Games', 'link'), path.join(home, 'Games', 'real')];
        fs.mkdirSync(real, { recursive: true });
        fs.symlinkSync(real, link);
        fs.writeFileSync(
            path.join(cfg, 'reading-blocks.json'),
            JSON.stringify({ games: [], folders: ['~/Games/link'] }),
        );
        const names = ['~/Games/link', '~/Games/real'];
        start(names).writer.reconcile(false);
        fs.unlinkSync(link);
        const later = start(names);
        expect(later.isOff('~/Games/real')).toBe(true);
        /* a second pass adds nothing */
        const before = blocksFile();
        later.writer.reconcile(false);
        expect(blocksFile()).toBe(before);
    });
});
