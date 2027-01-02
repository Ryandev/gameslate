import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { gameFolderRoots, resolvedFolder } from '../game-folders/game-folders.js';
import {
    exitCodeOf,
    extractInputs,
    readsText,
    gamePatterns,
    parseExtractArgs,
} from './extract-cli.js';
import { MAX_INPUT_FILE_BYTES } from '../game-folders/input-folders.js';
import { folderCheck } from '../attach/block-watch.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';

describe('parseExtractArgs', () => {
    /* Review fix: an empty or mistyped folder fell through to the plugin's offered folder. */
    it('refuses a folder with no files instead of building from somewhere else', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        expect(parseExtractArgs(['--input-dir', dir], ['*'])).toBe(
            `no files in ${dir} that the plugin reads (*)`,
        );
        expect(parseExtractArgs(['--input-dir', path.join(dir, 'typo')], ['*'])).toMatch(
            /no files in/,
        );
        fs.writeFileSync(path.join(dir, 'game.o2r'), '');
        expect(parseExtractArgs(['--input-dir', dir], ['*'])).toMatchObject({
            inputs: [path.join(dir, 'game.o2r')],
            pick: 'folder',
        });
    });

    /* review 2026-12-13: a folder over a limit died with a stack trace */
    it('SETTINGS-52: says in one line why a folder over a limit is refused', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        try {
            fs.writeFileSync(path.join(dir, 'disk.img'), '');
            fs.truncateSync(path.join(dir, 'disk.img'), MAX_INPUT_FILE_BYTES + 1);
            expect(parseExtractArgs(['--input-dir', dir], ['*'])).toBe(
                `${dir} disk.img is over 4 GiB, too big for a plugin that doesn't say which files it reads there (naming their types or names in its manifest raises the limit to 64 GiB)`,
            );
            /* the game's declared types: only those, up to 64 GiB */
            expect(parseExtractArgs(['--input-dir', dir], ['*.img'])).toMatchObject({
                inputs: [path.join(dir, 'disk.img')],
            });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("FILES-04: a folder given takes what any of the game's locations declares", () => {
        const at = (extensions?: string[]) => ({
            label: 'L',
            folders: ['~/g'],
            ...(extensions ? { extensions } : {}),
        });
        expect(gamePatterns([at(['.o2r', '.json']), at(['.z64', '.o2r'])])).toEqual([
            '*.o2r',
            '*.json',
            '*.z64',
        ]);
        expect(gamePatterns([at(['.o2r']), at()])).toEqual(['*.o2r', '*']);
        expect(
            gamePatterns([{ label: 'L', folders: ['~/g'], files: ['a.json', 'mods/*.o2r'] }]),
        ).toEqual(['a.json', 'mods/*.o2r']);
        expect(gamePatterns([])).toEqual([]);
    });

    it('FILES-04: a folder given hands over only the declared files', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        try {
            fs.mkdirSync(path.join(dir, 'mods'));
            for (const f of ['soh.json', 'retroarch.cfg', 'mods/a.o2r', 'mods/b.txt'])
                fs.writeFileSync(path.join(dir, f), '');
            expect(
                parseExtractArgs(['--input-dir', dir], ['soh.json', 'mods/*.o2r']),
            ).toMatchObject({
                inputs: [path.join(dir, 'mods', 'a.o2r'), path.join(dir, 'soh.json')],
            });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("FILES-04: refuses a file given that the plugin doesn't list, naming it", () => {
        const patterns = ['*.z64', 'mods/*.o2r'];
        expect(parseExtractArgs(['--input', '/x/retroarch.cfg'], patterns)).toBe(
            "/x/retroarch.cfg: the plugin doesn't list this file among those it reads (*.z64, mods/*.o2r)",
        );
        expect(
            parseExtractArgs(['--input', '/x/Game.Z64', '--input', '/y/hd.o2r'], patterns),
        ).toEqual({
            inputs: ['/x/Game.Z64', '/y/hd.o2r'],
            pick: 'files',
            partial: true,
            outDir: undefined,
        });
        expect(parseExtractArgs(['--input', '/x/.hidden.z64'], patterns)).toMatch(/doesn't list/);
    });

    it('FILES-04: a game whose plugin lists no files takes none, and says so', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        try {
            fs.writeFileSync(path.join(dir, 'a.bin'), '');
            for (const args of [
                ['--input', '/x/a.bin'],
                ['--input-dir', dir],
            ])
                expect(parseExtractArgs(args, [])).toBe(
                    'the plugin lists no files it reads for this game, so none can be given',
                );
            /* an output folder alone still builds from the folders the plugin offers */
            expect(parseExtractArgs(['--out-dir', '/tmp/out'], [])).toMatchObject({ inputs: [] });
            expect(parseExtractArgs(['--input-dir', dir], ['*.z64'])).toBe(
                `no files in ${dir} that the plugin reads (*.z64)`,
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('takes an output folder on its own, leaving the inputs to the offered folder', () => {
        expect(parseExtractArgs(['--out-dir', '/tmp/out'], ['*'])).toEqual({
            inputs: [],
            pick: 'folder',
            partial: false,
            outDir: '/tmp/out',
        });
        expect(parseExtractArgs([], ['*'])).toMatch(/usage/);
    });

    it('ASSETS-80: --part names the parts to build, and the build is partial', () => {
        /* on its own: the inputs are the folder the plugin offers */
        expect(parseExtractArgs(['--part', 'a', '--part', 'b'], ['*'])).toEqual({
            inputs: [],
            pick: 'folder',
            partial: true,
            outDir: undefined,
            onlyParts: ['a', 'b'],
        });
        expect(
            parseExtractArgs(['--input', '/x/Game.z64', '--part', 'a'], ['*.z64']),
        ).toMatchObject({ pick: 'files', partial: true, onlyParts: ['a'] });
        expect(parseExtractArgs(['--input', '/x/Game.z64'], ['*.z64'])).not.toHaveProperty(
            'onlyParts',
        );
    });

    it('ASSETS-80: --part with a folder given is partial, though that folder alone is not', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-'));
        try {
            fs.writeFileSync(path.join(dir, 'a.bin'), '');
            expect(parseExtractArgs(['--input-dir', dir, '--part', 'a'], ['*.bin'])).toMatchObject({
                pick: 'folder',
                partial: true,
                onlyParts: ['a'],
            });
            expect(parseExtractArgs(['--input-dir', dir], ['*.bin'])).toMatchObject({
                partial: false,
            });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('extractInputs', () => {
    it('SETTINGS-103: --input is a partial build; a folder is as partial as the location it reads', () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-')));
        try {
            fs.mkdirSync(path.join(home, 'Games', 'full'), { recursive: true });
            fs.mkdirSync(path.join(home, 'Games', 'icons'));
            fs.writeFileSync(path.join(home, 'Games', 'full', 'a.wad'), '');
            fs.writeFileSync(path.join(home, 'Games', 'icons', 'b.z64'), '');
            const game = {
                id: 'g',
                title: 'G',
                inputs: [
                    { label: 'WAD', folders: ['~/Games/full'], files: ['*.wad'] },
                    { label: 'ROM', folders: ['~/Games/icons'], files: ['*.z64'], partial: true },
                ],
                downloads: [],
                builds: [],
            };
            const pc = gameFolderRoots(home, () => {}, {
                ...posixHost,
                buildFoldersProblem: () => null,
            });
            const file = path.join(home, 'Games', 'full', 'a.wad');
            expect(extractInputs(game, ['--input', file], pc)).toMatchObject({ partial: true });
            expect(
                extractInputs(game, ['--input-dir', path.join(home, 'Games', 'full')], pc),
            ).toMatchObject({ partial: false });
            expect(
                extractInputs(game, ['--input-dir', path.join(home, 'Games', 'icons')], pc),
            ).toMatchObject({ partial: true });
            expect(extractInputs(game, [], pc)).toMatchObject({ partial: false });
            expect(extractInputs(game, ['--out-dir', path.join(home, 'o')], pc)).toMatchObject({
                partial: false,
            });
            fs.rmSync(path.join(home, 'Games', 'full'), { recursive: true });
            expect(extractInputs(game, [], pc)).toMatchObject({ partial: true });
            fs.mkdirSync(path.join(home, 'Games', 'full'), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', 'full', 'a.wad'), '');
            /* ASSETS-80: the parts asked for go on, and make the offered folder's build partial */
            expect(extractInputs(game, ['--part', 'a'], pc)).toMatchObject({
                partial: true,
                onlyParts: ['a'],
            });
            expect(
                extractInputs(
                    game,
                    ['--input-dir', path.join(home, 'Games', 'full'), '--part', 'a'],
                    pc,
                ),
            ).toMatchObject({ partial: true, onlyParts: ['a'] });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it("FILES-19: offers no folder while the system can't say where the player's own files are; a folder given still builds", () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-')));
        try {
            fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', 'g', 'a.z64'), '');
            const game = {
                id: 'g',
                title: 'G',
                inputs: [{ label: 'ROM', folders: ['~/Games/g'], files: ['*.z64'] }],
                downloads: [],
                builds: [],
            };
            const roots = (problem: string | null) =>
                gameFolderRoots(home, () => {}, {
                    ...posixHost,
                    buildFoldersProblem: () => problem,
                });
            expect(extractInputs(game, [], roots('no answer'))).toBe('no answer');
            expect(extractInputs(game, [], roots(null))).toMatchObject({
                inputs: [path.join(home, 'Games', 'g', 'a.z64')],
            });
            expect(
                extractInputs(
                    game,
                    ['--input-dir', path.join(home, 'Games', 'g')],
                    roots('no answer'),
                ),
            ).toMatchObject({ inputs: [path.join(home, 'Games', 'g', 'a.z64')] });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it('SETTINGS-76, 78: refuses an offered folder the player blocked, or any while the block file is damaged', () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-')));
        try {
            fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', 'g', 'a.z64'), '');
            const game = {
                id: 'g',
                title: 'G',
                inputs: [{ label: 'ROM', folders: ['~/Games/g'], files: ['*.z64'] }],
                downloads: [],
                builds: [],
            };
            const pc = gameFolderRoots(home, () => {}, {
                ...posixHost,
                buildFoldersProblem: () => null,
            });
            const config = path.join(home, 'config');
            const blocks = new ReadingBlocks(config, () => {});
            const refuse = (folder: string) => blocks.folderProblem(folder);
            expect(
                extractInputs(game, [], pc, { problem: refuse, withoutOff: read => read }),
            ).toMatchObject({ pick: 'folder' });
            expect(blocks.setFolder('~/Games/g', true, true)).toBeNull();
            expect(extractInputs(game, [], pc, { problem: refuse, withoutOff: read => read })).toBe(
                '~/Games/g: that folder is blocked in Settings.',
            );
            fs.writeFileSync(path.join(config, 'reading-blocks.json'), '{broken');
            expect(
                extractInputs(game, [], pc, { problem: refuse, withoutOff: read => read }),
            ).toMatch(/Can't read what you blocked/);
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it('FILES-43: extract-assets leaves out a switched-off folder inside the offered one', () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-')));
        try {
            const x = path.join(home, 'Games', 'x');
            fs.mkdirSync(path.join(x, 'mods'), { recursive: true });
            fs.writeFileSync(path.join(x, 'a.bin'), '');
            fs.writeFileSync(path.join(x, 'mods', 'm.bin'), '');
            const files = ['*.bin', 'mods/*.bin'];
            const game = {
                id: 'g',
                title: 'G',
                inputs: [{ label: 'x', folders: ['~/Games/x'], files }],
                downloads: [],
                builds: [],
            };
            const pc = gameFolderRoots(home, () => {}, {
                ...posixHost,
                buildFoldersProblem: () => null,
            });
            const config = path.join(home, 'config');
            const inputs = () => extractInputs(game, [], pc, folderCheck(config, pc, false));
            expect(inputs()).toMatchObject({
                inputs: [path.join(x, 'a.bin'), path.join(x, 'mods', 'm.bin')],
            });
            const off = new ReadingBlocks(config, () => {});
            expect(off.setFolder('~/Games/x/mods', true, true)).toBeNull();
            expect(inputs()).toMatchObject({ inputs: [path.join(x, 'a.bin')] });
            fs.rmSync(path.join(x, 'a.bin'));
            expect(inputs()).toBe(
                '~/Games/x: every file maps would be built from there is in a folder that is switched off.',
            );
            expect(extractInputs(game, [], pc, folderCheck(config, pc, true))).toBe(
                "~/Games/x: this game's folders are off in Permissions.",
            );
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it('SETTINGS-76: a folder blocked by one name is blocked by another that leads to the same folder', () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cli-')));
        try {
            fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', 'g', 'a.z64'), '');
            /* a junction needs no rights on Windows; on other systems it is a plain link */
            fs.symlinkSync(
                path.join(home, 'Games', 'g'),
                path.join(home, 'Games', 'link'),
                'junction',
            );
            const game = {
                id: 'g',
                title: 'G',
                inputs: [{ label: 'ROM', folders: ['~/Games/g'], files: ['*.z64'] }],
                downloads: [],
                builds: [],
            };
            const pc = gameFolderRoots(home, () => {}, {
                ...posixHost,
                buildFoldersProblem: () => null,
            });
            const blocks = new ReadingBlocks(path.join(home, 'config'), () => {});
            const refuse = (folder: string) =>
                blocks.folderProblem(folder, f => resolvedFolder(f, pc));
            expect(blocks.setFolder('~/Games/link', true, true)).toBeNull();
            expect(extractInputs(game, [], pc, { problem: refuse, withoutOff: read => read })).toBe(
                '~/Games/g: that folder is blocked in Settings.',
            );
            /* a block on a folder that doesn't exist is compared as named */
            expect(blocks.setFolder('~/Games/link', false, true)).toBeNull();
            expect(blocks.setFolder('~/Games/gone', true, true)).toBeNull();
            expect(
                extractInputs(game, [], pc, { problem: refuse, withoutOff: read => read }),
            ).toMatchObject({ pick: 'folder' });
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });
});

describe('readsText', () => {
    it('FILES-06: prints the lines the cog shows, every folder with what it reads there', () => {
        expect(
            readsText([
                { label: 'Port', folders: ['~/Games/soh'], files: ['soh.json', 'mods/*.o2r'] },
                { label: 'All', folders: ['~/Games/all'] },
            ]),
        ).toEqual([
            'Read, to build maps, from these folders:',
            '  ~/Games/all: every file',
            '  ~/Games/soh: soh.json; in its mods folder: every .o2r file',
        ]);
        expect(readsText([])).toEqual(['The plugin lists no files it reads for this game.']);
    });
});

describe('exitCodeOf', () => {
    /* Regression (2026-12-06): Freedoom 2's first build failed 2 of 33 assets and exited 0. */
    it('is 0 only when every asset was built or up to date, and there was one', () => {
        const run = {
            built: 31,
            upToDate: 2,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        expect(exitCodeOf(run)).toBe(0);
        expect(exitCodeOf({ ...run, failed: 2 })).toBe(1);
        expect(exitCodeOf({ ...run, cancelled: true })).toBe(1);
        expect(
            exitCodeOf({
                built: 0,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            }),
        ).toBe(1);
    });

    /* the map is written, but a plugin author's build check must hear about it (pin-categories.ts) */
    it('is 1 when the pins name a category the pack does not declare', () => {
        const run = { built: 1, upToDate: 0, failed: 0, cancelled: false };
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [] })).toBe(0);
        const line = 'g: 1 pin in category "x"';
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [{ from: 'current', line }] })).toBe(
            1,
        );
        /* an earlier build's map: reported, but not the current plugin's doing */
        const earlier = { from: 'earlier build' as const, line };
        expect(exitCodeOf({ ...run, undeclaredPinCategories: [earlier] })).toBe(0);
    });
});
