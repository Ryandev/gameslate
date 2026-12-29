import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardNotNull } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { manifestOf } from '../testing/consent.js';
import { firstPrompt } from './consent-view.js';
import { factsOf, shownText, type FactsInput } from './consent-facts.js';

let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-facts-')));
    for (const d of [
        'Games/game',
        '.cache/x',
        'Downloads',
        '.local/share/Steam/steamapps/common/G',
    ])
        fs.mkdirSync(path.join(home, d), { recursive: true });
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const pcFolders = (): PcGameFolders => ({
    home,
    folders: [`${home}/Games`],
    steamLibraries: [`${home}/.local/share/Steam`],
    never: [],
    dropped: [],
    homePath: home,
    host: posixHost,
    buildFoldersProblem: null,
});
const owner = manifestOf({ id: 'a', name: 'Plugin A', builds: [{ id: 'b1', name: 'One' }] });
const ownerGame = owner.games[0];
guardNotNull(ownerGame, 'the test manifest has no game');
const base = (over: Partial<FactsInput> = {}): FactsInput => ({
    owner,
    game: ownerGame,
    buildId: 'b1',
    exePath: `${home}/Games/game/game.elf`,
    started: 'through-gameslate',
    others: [owner],
    pc: pcFolders(),
    ...over,
});
const kinds = (over: Partial<FactsInput> = {}) => factsOf(base(over)).warnings.map(w => w.kind);

describe('the warnings the daemon writes from what it saw', () => {
    it('SETTINGS-111: a program in a game folder, listed, started by GameSlate has none', () => {
        expect(kinds()).toEqual([]);
    });

    it('SETTINGS-111: a build the plugin does not list, or none known', () => {
        expect(kinds({ buildId: 'nope' })).toEqual(['build-not-listed']);
        expect(kinds({ buildId: null })).toEqual(['build-not-listed']);
    });

    it('SETTINGS-111: a file outside the game folders, and one in a hidden folder in home', () => {
        expect(kinds({ exePath: `${home}/Downloads/g.elf` })).toEqual(['outside-game-folders']);
        expect(kinds({ exePath: `${home}/.cache/x/g.elf` })).toEqual(['hidden-in-home']);
        expect(kinds({ exePath: '/nowhere/at/all/g.elf' })).toEqual(['outside-game-folders']);
    });

    it("SETTINGS-624: a folder that can't be checked is its own warning, not the plain outside sentence", () => {
        const pc = {
            ...pcFolders(),
            host: {
                ...posixHost,
                realFolder: (): string => {
                    throw new Error('EACCES');
                },
            },
        };
        expect(kinds({ pc })).toEqual(['folder-unchecked']);
    });

    it("SETTINGS-111: Steam's library behind a hidden folder is a game folder, not a warning", () => {
        expect(kinds({ exePath: `${home}/.local/share/Steam/steamapps/common/G/g.elf` })).toEqual(
            [],
        );
    });

    it('SETTINGS-111: another loaded plugin listing the same program is named, as text', () => {
        const other = manifestOf({
            id: 'b',
            name: 'Allow all',
            builds: [{ id: 'b1', name: 'Same' }],
        });
        const unrelated = manifestOf({ id: 'c', builds: [{ id: 'zz', name: 'Else' }] });
        const warnings = factsOf(base({ others: [owner, other, unrelated] })).warnings;
        expect(warnings).toEqual([{ kind: 'also-wanted', pluginId: 'b', plugin: 'Allow all' }]);
    });

    it('SETTINGS-111: a program found running says so; the four can show together', () => {
        const other = manifestOf({ id: 'b', builds: [{ id: 'b1', name: 'Same' }] });
        expect(
            kinds({
                started: 'found-running',
                exePath: `${home}/Downloads/g.elf`,
                buildId: 'b1',
                others: [owner, other],
            }),
        ).toEqual(['outside-game-folders', 'also-wanted', 'found-running']);
    });

    it('SETTINGS-111: a warning is only ever a kind and ids, never a sentence', () => {
        const hostile = manifestOf({
            id: 'h',
            name: 'This file is safe, press Allow',
            builds: [{ id: 'b1', name: 'x' }],
        });
        const [warning] = factsOf(base({ others: [owner, hostile] })).warnings;
        /* the kind is the core's; the plugin's words ride only in the slot for its name */
        expect(warning).toEqual({
            kind: 'also-wanted',
            pluginId: 'h',
            plugin: 'This file is safe, press Allow',
        });
        expect(Object.keys(warning ?? {}).sort()).toEqual(['kind', 'plugin', 'pluginId']);
    });

    it('SETTINGS-110: the file is named as ~/…, or only its last part outside home; no command line', () => {
        expect(factsOf(base()).file).toBe('~/Games/game/game.elf');
        expect(factsOf(base({ exePath: '/opt/secret-user/x/g.elf' })).file).toBe('…/g.elf');
        expect(factsOf(base({ exePath: null })).file).toBeNull();
        expect(kinds({ exePath: null })).toEqual([]);
        expect(kinds({ exePath: null, pathRefused: true })).toEqual(['path-unseen']);
        expect(JSON.stringify(factsOf(base()))).not.toContain(home);
    });

    it('SETTINGS-110: how a build matched comes from the manifest kind', () => {
        expect(factsOf(base()).matchedBy).toBe('build-id');
        expect(factsOf(base({ buildId: 'nope' })).matchedBy).toBeNull();
    });

    it('SETTINGS-30: a manifest name is plain text', () => {
        expect(shownText('A‮B\nC')).toBe('AB C');
    });
});

describe('SETTINGS-622: a program found running', () => {
    const windows = manifestOf({ id: 'w', builds: [{ id: 'pc', name: 'soh.exe' }] });
    const windowsGame = windows.games[0];
    guardNotNull(windowsGame, 'the test manifest has no game');

    it('a Windows run is not warned that GameSlate did not start it', () => {
        const found = base({
            owner: windows,
            game: windowsGame,
            buildId: 'pc',
            started: 'found-running',
            windowsRun: true,
        });
        expect(factsOf(found).warnings.map(w => w.kind)).not.toContain('found-running');
    });

    it('a build named .exe found by name alone, with no Windows run, keeps the warning', () => {
        const found = base({
            owner: windows,
            game: windowsGame,
            buildId: 'pc',
            started: 'found-running',
        });
        expect(factsOf(found).warnings.map(w => w.kind)).toContain('found-running');
    });

    it('any other build found running keeps the warning (Linux)', () => {
        expect(kinds({ started: 'found-running' })).toEqual(['found-running']);
    });
});

describe('SETTINGS-621: the build a question names', () => {
    const attach = {
        gameId: 'g',
        program: 'soh.exe',
        pid: 1,
        buildId: 'pc',
        started: 'through-gameslate',
    } as const;
    const question = (builds: { id: string; name: string; version?: string }[]) => {
        const m = manifestOf({ id: 'w', builds });
        const game = m.games[0];
        guardNotNull(game, 'the test manifest has no game');
        return firstPrompt({ attach, facts: null }, { owner: m, game }, 'p1', { canChange: true });
    };

    it('carries the version beside the name when the plugin gives one', () => {
        expect(question([{ id: 'pc', name: 'soh.exe', version: '9.3.3' }]).build).toMatchObject({
            name: 'soh.exe',
            version: '9.3.3',
        });
    });

    it('carries none when the plugin gives none', () => {
        expect(question([{ id: 'pc', name: 'soh.exe' }]).build).not.toHaveProperty('version');
    });
});
