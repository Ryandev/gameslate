import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BuildPin } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { gameCodeBeside, type GameCode } from './game-code.js';
import { matchElfProgram, matchPeImages } from './process-match.js';

const sha1Of = (text: string) => createHash('sha1').update(text).digest('hex');
const OURS = sha1Of('our game');
const THEIRS = sha1Of('another game');

describe('gameCodeBeside', () => {
    let folder: string;
    let hashes: ImageHashes;
    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'game-code-'));
        hashes = new ImageHashes({ file: null, log: () => {} });
    });
    afterEach(() => fs.rmSync(folder, { recursive: true }));

    const install = (data: string, code: string | null) => {
        const managed = path.join(folder, data, 'Managed');
        fs.mkdirSync(managed, { recursive: true });
        if (code !== null) fs.writeFileSync(path.join(managed, 'Assembly-CSharp.dll'), code);
    };
    const beside = (program: string) => gameCodeBeside(path.join(folder, program), hashes);

    it.each([
        ['Game.x86_64', 'Game_Data'],
        ['Game.exe', 'Game_Data'],
        ['Game.exe', 'game_data'],
        ['Game', 'Game_Data'],
        ['Game 2.5', 'Game 2.5_Data'],
        ['Game.x86_64 (deleted)', 'Game_Data'],
    ])('MONO-01: %s: checking at first, then the sha1 of the code in %s', async (program, data) => {
        install(data, 'our game');
        expect(beside(program)).toEqual({ kind: 'checking' });
        await vi.waitFor(() => expect(beside(program)).toEqual({ kind: 'sha1', sha1: OURS }), {
            timeout: 20_000,
        });
    });

    it("none for a program that isn't Unity's", () => {
        expect(beside('Game.x86_64')).toEqual({ kind: 'none' });
    });

    it('MONO-02: unreadable, not none, where the folder is there without its code', () => {
        install('Game_Data', null);
        expect(beside('Game.x86_64')).toEqual({
            kind: 'unreadable',
            reason: expect.stringContaining("Assembly-CSharp.dll couldn't be hashed"),
        });
    });

    it.each(['UnityPlayer.so', 'UnityPlayer.dll'])(
        'MONO-02: unreadable, not none, for a program beside %s and no data folder',
        player => {
            fs.writeFileSync(path.join(folder, player), '');
            expect(beside('Game.x86_64').kind).toBe('unreadable');
        },
    );

    /* a file system that ignores case makes one folder of them */
    it.runIf(process.platform === 'linux')(
        'MONO-02: unreadable when two folders differ only in case',
        () => {
            install('Game_Data', 'our game');
            install('game_data', 'another game');
            expect(beside('Game.exe').kind).toBe('unreadable');
        },
    );

    it('MONO-02: unreadable, not none, when it cannot tell whether the folder is there', () => {
        vi.spyOn(fs, 'readdirSync').mockImplementation(() => {
            throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
        });
        expect(beside('Game.x86_64').kind).toBe('unreadable');
        vi.restoreAllMocks();
    });
});

const plugin = (gameId: string, pin: BuildPin): PinnedSource => ({
    gameId,
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['stock-player', { region: 'any' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([['stock-player', pin]]),
});

/* one stock Unity player, as an ELF and as a PE under Proton: both ways of matching say the same */
describe.each([
    [
        'a native program',
        'Linux',
        (plugins: PinnedSource[], code: GameCode, replaced = '') =>
            matchElfProgram(`/games/x/Game.x86_64${replaced}`, () => 'stock-player', plugins, {
                platforms: [],
                gameCode: () => code,
            }),
    ],
    [
        'a program under Proton',
        'Windows',
        (plugins: PinnedSource[], code: GameCode, replaced = '') =>
            matchPeImages(
                [{ exePath: `/games/x/Game.exe${replaced}`, pe: { buildId: 'stock-player' } }],
                plugins,
                { platforms: [], gameCode: () => code },
            ),
    ],
])('%s that is a Unity player', (_, system, match) => {
    const ours = plugin('ours', { kind: 'program', gameCodeSha1: [sha1Of('older'), OURS] });
    const theirs = plugin('theirs', { kind: 'program', gameCodeSha1: [THEIRS] });

    it('MONO-01: is matched by the build that pins its code, whichever plugin comes first', () => {
        const code: GameCode = { kind: 'sha1', sha1: OURS };
        expect(match([ours, theirs], code)?.plugin).toBe(ours);
        expect(match([theirs, ours], code)?.plugin).toBe(ours);
    });

    it('MONO-01: is matched by none when the code is another game, and the player is told', () => {
        const found = match([ours, theirs], { kind: 'sha1', sha1: sha1Of('a third game') });
        expect(found?.plugin).toBeUndefined();
        expect(found?.unsupportedReason).toBe('image-refused');
        expect(found?.unsupportedDetail).toContain("isn't one its plugin reads");
    });

    it('MONO-32: another version of a game a plugin knows by its file name is named to the player', () => {
        const hinted = { ...theirs, executableHints: ['Game.x86_64', 'Game.exe'] };
        const patched: GameCode = { kind: 'sha1', sha1: sha1Of('a patch') };
        const said = { gameId: 'theirs', buildId: 'stock-player', system };
        /* whichever is asked first, and never the one whose player it only shares */
        expect(match([ours, hinted], patched)?.unsupportedVersion).toEqual(said);
        expect(match([hinted, ours], patched)?.unsupportedVersion).toEqual(said);
        expect(match([hinted, ours], patched)?.plugin).toBeUndefined();
        expect(match([ours, theirs], patched)?.unsupportedVersion).toBeUndefined();
        /* its file replaced by an update while it runs */
        expect(match([ours, hinted], patched, ' (deleted)')?.unsupportedVersion).toEqual(said);
    });

    it('MONO-32: its plugin is found by the name though only another game pins this player', () => {
        const code: GameCode = { kind: 'sha1', sha1: sha1Of('a patch on a newer Unity') };
        const newer = {
            ...theirs,
            supportedBuildIds: new Map([['another-player', { region: 'any' }]]),
            executableHints: ['Game.x86_64', 'Game.exe'],
        };
        for (const plugins of [
            [ours, newer],
            [newer, ours],
        ]) {
            const found = match(plugins, code);
            expect(found?.unsupportedVersion).toEqual({
                gameId: 'theirs',
                buildId: 'stock-player',
                system,
            });
            expect(found?.unsupportedDetail).toMatch(/^theirs: /);
            expect(found?.unsupportedDetail).not.toContain('ours');
            expect(found?.plugin).toBeUndefined();
        }
    });

    it('MONO-32: no version is named while the code is checked, or when it could not be read', () => {
        const hinted = { ...ours, executableHints: ['Game.x86_64', 'Game.exe'] };
        for (const code of [
            { kind: 'checking' },
            { kind: 'none' },
            { kind: 'unreadable', reason: 'the store is damaged' },
        ] as const)
            expect(match([hinted], code)?.unsupportedVersion).toBeUndefined();
    });

    it('MONO-01: is matched by none while its code is checked, and the player is told', () => {
        const found = match([ours], { kind: 'checking' });
        expect(found?.plugin).toBeUndefined();
        expect(found?.unsupportedReason).toBe('checking');
        expect(found?.unsupportedDetail).toContain('checking');
    });

    it.each<GameCode>([{ kind: 'unreadable', reason: 'the store is damaged' }, { kind: 'none' }])(
        'MONO-02: is refused when its code is $kind, though the build id is right',
        code => {
            const found = match([ours], code);
            expect(found?.plugin).toBeUndefined();
            expect(found?.unsupportedReason).toBe('image-refused');
        },
    );

    const UNPINNED = "doesn't say which Unity game";
    it.each<[GameCode['kind'], GameCode, string]>([
        ['sha1', { kind: 'sha1', sha1: OURS }, UNPINNED],
        ['checking', { kind: 'checking' }, UNPINNED],
        /* what went wrong, not a fault of the plugin's */
        ['unreadable', { kind: 'unreadable', reason: 'the store is damaged' }, 'store is damaged'],
    ])('MONO-02: is refused to a build that pins no code (%s)', (_kind, code, said) => {
        for (const pin of [{ kind: 'program' }, { kind: 'unsaid' }] as const) {
            const found = match([plugin('any', pin)], code);
            expect(found?.plugin).toBeUndefined();
            expect(found?.unsupportedDetail).toContain(said);
        }
    });

    it("a program that isn't Unity's is matched by its build id, as before", () => {
        const any = plugin('any', { kind: 'program' });
        expect(match([any], { kind: 'none' })?.plugin).toBe(any);
    });

    it('MONO-02: the player is told why the code could not be read', () => {
        const found = match([ours], { kind: 'unreadable', reason: 'the store is damaged' });
        expect(found?.unsupportedDetail).toContain('the store is damaged');
    });

    it('every plugin that refuses is said', () => {
        const found = match([plugin('any', { kind: 'program' }), ours], {
            kind: 'sha1',
            sha1: THEIRS,
        });
        expect(found?.unsupportedDetail).toMatch(/any: .*; ours: /);
    });

    it('no notice holds the path of the program', () => {
        const codes: GameCode[] = [
            { kind: 'none' },
            { kind: 'checking' },
            { kind: 'unreadable', reason: 'the store is damaged' },
            { kind: 'sha1', sha1: THEIRS },
        ];
        for (const code of codes)
            expect(match([ours], code)?.unsupportedDetail).not.toMatch(/\/games|x86_64|\.exe/);
    });
});
