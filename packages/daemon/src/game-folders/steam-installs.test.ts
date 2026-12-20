import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameFolderRoots, judgeInputFolder } from './game-folders.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { windowsHost } from '../windows/folders.js';
import type { KnownFoldersState } from '../windows/known-folders.js';

/* FILES-21: a Steam install wherever it is and whatever it's named, by its own files */

const STEAM = /: it holds Steam's settings and logins$/;
const LOGINS = /: that's Steam's settings and logins$/;

describe.skipIf(process.platform === 'win32')('on Linux', () => {
    let home = '';
    beforeEach(() => {
        home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-steam-')));
    });
    afterEach(() => {
        fs.chmodSync(home, 0o755);
        fs.rmSync(home, { recursive: true, force: true });
    });
    const put = (rel: string, file?: string) => {
        fs.mkdirSync(path.join(home, rel), { recursive: true });
        if (file) fs.writeFileSync(path.join(home, rel, file), '');
    };
    const judged = (folder: string) =>
        judgeInputFolder(
            folder,
            [],
            gameFolderRoots(home, () => {}),
        );

    it('an old Steam under ~/Games, by its login list, is refused with its logins', () => {
        put('Games/OldSteam/config', 'loginusers.vdf');
        put('Games/OldSteam/userdata/1');
        put('Games/OldSteam/steamapps/common/G/sub');
        expect(judged('~/Games/OldSteam')).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(STEAM),
        });
        for (const f of ['~/Games/OldSteam/config', '~/Games/OldSteam/userdata/1'])
            expect(judged(f)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(LOGINS),
            });
        expect(judged('~/Games/OldSteam/steamapps/common/G/sub').verdict).toBe('game');
        /* its logs, caches and app manifests name the account: only its games are readable */
        put('Games/OldSteam/logs');
        put('Games/OldSteam/steamapps/common');
        put('Games/OldSteam/steamapps/workshop/content/1');
        for (const f of [
            '~/Games/OldSteam/logs',
            '~/Games/OldSteam/steamapps',
            '~/Games/OldSteam/steamapps/common',
            '~/Games/OldSteam/steamapps/workshop/content/1',
        ])
            expect(judged(f), f).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(LOGINS),
            });
        /* a folder beside it, and one without the markers, are untouched */
        put('Games/Other', 'game.z64');
        expect(judged('~/Games/Other').verdict).toBe('game');
    });

    it('names match in any letter case: CONFIG/Config.VDF, and Steam.sh beside a Config folder', () => {
        put('Games/A/CONFIG', 'Config.VDF');
        put('Games/B/Config', 'other.txt');
        fs.writeFileSync(path.join(home, 'Games/B/Steam.sh'), '');
        for (const f of ['~/Games/A', '~/Games/B'])
            expect(judged(f)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(STEAM),
            });
        /* a config folder alone, or Steam's program with no config folder, is no install */
        put('Games/C/config', 'other.txt');
        put('Games/D', 'steam.sh');
        fs.writeFileSync(path.join(home, 'Games/D/config'), 'a file, not a folder');
        for (const f of ['~/Games/C', '~/Games/D']) expect(judged(f).verdict, f).toBe('game');
    });

    it("Steam's own install stays where it is: Doom's rerelease folder is a game folder", () => {
        put('.local/share/Steam/config', 'config.vdf');
        put('.local/share/Steam/steamapps/common/Ultimate Doom/rerelease');
        fs.writeFileSync(path.join(home, '.local/share/Steam/steam.sh'), '');
        expect(judged('~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease')).toEqual({
            verdict: 'game',
            dir: path.join(home, '.local/share/Steam/steamapps/common/Ultimate Doom/rerelease'),
        });
    });

    it.skipIf(process.getuid?.() === 0)(
        "FILES-23: Steam's config that can't be listed (as GameSlate's service makes it) leaves its games readable",
        () => {
            put('.local/share/Steam/config', 'config.vdf');
            put('.local/share/Steam/steamapps/common/Ultimate Doom/rerelease');
            const config = path.join(home, '.local/share/Steam/config');
            fs.chmodSync(config, 0o000);
            try {
                expect(
                    judged('~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease'),
                ).toEqual({
                    verdict: 'game',
                    dir: path.join(
                        home,
                        '.local/share/Steam/steamapps/common/Ultimate Doom/rerelease',
                    ),
                });
                put('Games/OldSteam/config', 'config.vdf');
                put('Games/OldSteam/steamapps/common/G');
                put('Games/OldSteam/logs');
                fs.chmodSync(path.join(home, 'Games/OldSteam/config'), 0o000);
                expect(judged('~/Games/OldSteam/steamapps/common/G').verdict).toBe('game');
                expect(judged('~/Games/OldSteam/logs')).toMatchObject({
                    verdict: 'forbidden',
                    reason: expect.stringMatching(LOGINS),
                });
            } finally {
                fs.chmodSync(config, 0o755);
                if (fs.existsSync(path.join(home, 'Games/OldSteam/config')))
                    fs.chmodSync(path.join(home, 'Games/OldSteam/config'), 0o755);
            }
        },
    );

    it.skipIf(process.getuid?.() === 0)(
        "a folder above that can't be listed refuses the folder",
        () => {
            put('Games/G');
            fs.chmodSync(path.join(home, 'Games'), 0o311);
            try {
                expect(judged('~/Games/G')).toMatchObject({
                    verdict: 'forbidden',
                    reason: expect.stringMatching(/which can't be read: ~\/Games \(EACCES\)$/),
                });
            } finally {
                fs.chmodSync(path.join(home, 'Games'), 0o755);
            }
        },
    );
});

describe('on Windows', () => {
    const HOME = 'C:\\Users\\Bob';
    const known: KnownFoldersState = { kind: 'known', folders: { ownFiles: [], steam: [] } };
    const judged = (folder: string, disk: Parameters<typeof fakeDisk>[0]) =>
        judgeInputFolder(
            folder,
            [],
            gameFolderRoots(
                HOME,
                () => {},
                windowsHost({}, fakeDisk(disk), () => known),
            ),
        );
    /* D:\Old reached as a game folder, through ~/ROMs */
    const old = (folders: string[], files: string[] = []) => ({
        folders: [
            `${HOME}\\Games`,
            'D:\\Old\\steamapps\\common\\G\\sub',
            'D:\\Games\\G',
            ...folders,
        ],
        files,
        links: { [`${HOME}\\ROMs`]: 'D:\\Old', [`${HOME}\\Games\\g`]: 'D:\\Games\\G' },
    });

    it("Steam.exe beside a Config folder: the install and its logins are refused; its games aren't", () => {
        const disk = old(['D:\\Old\\Config', 'D:\\Old\\userdata'], ['D:\\Old\\Steam.exe']);
        expect(judged('~/ROMs', disk)).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(STEAM),
        });
        for (const f of ['~/ROMs/config/x', '~/ROMs/userdata'])
            expect(judged(f, disk)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(LOGINS),
            });
        expect(judged('~/ROMs/steamapps/common/G/sub', disk)).toEqual({
            verdict: 'game',
            dir: 'D:\\Old\\steamapps\\common\\G\\sub',
        });
    });

    it('the same with only config\\loginusers.vdf, and with steamcmd.exe', () => {
        for (const disk of [
            old(['D:\\Old\\config'], ['D:\\Old\\config\\loginusers.vdf']),
            old(['D:\\Old\\config'], ['D:\\Old\\steamcmd.exe']),
        ])
            expect(judged('~/ROMs', disk)).toMatchObject({
                verdict: 'forbidden',
                reason: expect.stringMatching(STEAM),
            });
    });

    it('a folder elsewhere is not checked: it is never read', () => {
        expect(judged('~/Games/g', { ...old([]), unlistable: ['D:\\Games'] }).verdict).toBe(
            'elsewhere',
        );
    });

    it('a folder with no marker is unchanged; a check that fails refuses', () => {
        expect(judged('~/Games/g', old([])).verdict).toBe('elsewhere');
        expect(judged('~/ROMs/steamapps/common/G', old([])).verdict).toBe('game');
        expect(
            judged('~/ROMs/steamapps/common/G', { ...old([]), unlistable: ['D:\\Old\\steamapps'] }),
        ).toMatchObject({
            verdict: 'forbidden',
            reason: expect.stringMatching(/can't be read: .*steamapps \(EPERM\)$/),
        });
    });
});
