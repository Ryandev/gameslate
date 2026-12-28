import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentDesk } from '../attach/consent-desk.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { wrapperGate } from '../attach/source-gate.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { PERMISSION_FILES, foldersProblemOf, permissionListing } from './permission-host.js';

/* "Is this game's status Blocked right now?" asked in one place and given to every reader and
 * builder (docs/specs/settings.md, SETTINGS-296): a real control, desk and stores over files in a
 * temporary home. */

let home: string;
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-game-blocked-'));
    vi.stubEnv('HOME', home);
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const configDir = () => path.join(home, '.config');
const put = (name: string, text: string) => fs.writeFileSync(path.join(configDir(), name), text);
const store = (change: { read?: boolean; live?: boolean }, held: object = {}) =>
    JSON.stringify({
        version: 1,
        games: { g: { read: true, live: true, filesAgain: false, ...change } },
        held,
    });
const answer = (which: 'allow' | 'never') =>
    JSON.stringify({
        entries: [{ pluginId: 'demo', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: which }],
    });

/* 'desk': the daemon's control. 'wrapper': what `gameslate run` builds: no desk, the answers file
 * read by the control itself. */
function rig(
    kind: 'desk' | 'wrapper' = 'desk',
    extra: Partial<ConstructorParameters<typeof PluginControl>[0]> = {},
) {
    fs.mkdirSync(configDir(), { recursive: true });
    const l = loaded();
    const blocks = new ReadingBlocks(configDir(), () => {});
    const consents = new ReadingConsents(configDir(), () => {});
    const consent = new ConsentDesk({
        consents,
        blocks,
        plugins: () => l.plugins,
        pc: () => null,
        exePathOf: () => ({ kind: 'gone' }),
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: () => {},
    });
    const running = new RunningFolders(
        configDir(),
        () => {},
        () => ({ exePath: () => '/nowhere/none', environment: () => '' }),
    );
    const control = new PluginControl({
        loaded: l,
        fileGrants: grantsFor(configDir(), l),
        startAssetJob: () => ({ done: new Promise(() => {}), cancel: () => {} }),
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks,
        consent: kind === 'desk' ? consent : undefined,
        consents: kind === 'wrapper' ? consents : undefined,
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: () => {},
        gameFolders: () => ({ ...gameFolderRoots(home, () => {}), running }),
        refreshFolders: () => Promise.resolve(),
        runningFolders: running,
        ...extra,
    });
    return { control };
}

const OLD_FOLDERS = JSON.stringify({ folders: [], games: [] });

describe('only the daemon moves the old switches to the new store (#546 finding 18)', () => {
    it('SETTINGS-352: a control built with a desk moves them at start, and the wrapper’s or a command’s writes nothing', () => {
        for (const kind of ['desk', 'wrapper'] as const) {
            fs.rmSync(configDir(), { recursive: true, force: true });
            fs.mkdirSync(configDir(), { recursive: true });
            put('plugins.json', JSON.stringify({ off: { demo: ['live'] } }));
            rig(kind);
            expect(fs.existsSync(path.join(configDir(), 'permissions.json')), kind).toBe(
                kind === 'desk',
            );
        }
    });
});

describe('the live reader asks one question (SETTINGS-296)', () => {
    const refusals: [string, () => void][] = [
        ['its main switch is off', () => put('permissions.json', store({ read: false }))],
        ['its live switch is off', () => put('permissions.json', store({ live: false }))],
        [
            'its plugin’s old live switch is held off',
            () => put('permissions.json', store({}, { demo: ['live'] })),
        ],
        ['permissions.json is damaged', () => put('permissions.json', '{ nope')],
        ['reading-blocks.json is damaged', () => put('reading-blocks.json', '{ nope')],
        ['reading-consents.json is damaged', () => put('reading-consents.json', '{ nope')],
        ['game-folders.json is damaged', () => put('game-folders.json', '{ nope')],
    ];
    for (const kind of ['desk', 'wrapper'] as const) {
        for (const [why, make] of refusals) {
            it(`SETTINGS-296: ${kind}: refused while ${why}, and not once it is put right`, () => {
                const { control } = rig(kind);
                const gate = wrapperGate(control);
                put('reading-blocks.json', OLD_FOLDERS);
                expect(gate.refused('g')).toBe(false);
                expect(control.liveRefused('g')).toBe(false);
                make();
                expect(gate.refused('g')).toBe(true);
                expect(control.liveRefused('g')).toBe(true);
                for (const name of [
                    'permissions.json',
                    'reading-consents.json',
                    'game-folders.json',
                ])
                    fs.rmSync(path.join(configDir(), name), { force: true });
                put('reading-blocks.json', OLD_FOLDERS);
                expect(gate.refused('g')).toBe(false);
            });
        }
    }

    it('SETTINGS-296: a game allowed, live off and every folder off is Blocked on the page and refused to a running wrapper', () => {
        const { control } = rig();
        put('reading-consents.json', answer('allow'));
        put('permissions.json', store({ live: false }));
        const folders = permissionListing(control).games[0]?.switches.folders ?? [];
        put(
            'reading-blocks.json',
            JSON.stringify({ folders: folders.map(f => f.folder), games: [] }),
        );
        expect(permissionListing(control).games[0]?.status).toBe('blocked');
        expect(wrapperGate(control).refused('g')).toBe(true);
        expect(control.gameBlocked('g')).toBe(true);
    });
});

describe('the page and the live reader read the same files (SETTINGS-367)', () => {
    const FILES = [...PERMISSION_FILES].filter(f => f !== 'plugins.json');

    it('SETTINGS-367: each file damaged in turn, the page says damaged exactly when the reader refuses', () => {
        for (const name of FILES) {
            fs.rmSync(configDir(), { recursive: true, force: true });
            const { control } = rig();
            put(name, '{ nope');
            expect(permissionListing(control).problem, name).not.toBeNull();
            expect(control.liveRefused('g'), name).toBe(true);
            expect(control.gate().problem(), name).not.toBeNull();
            expect(control.liveSources(), name).toEqual([]);
        }
    });

    it('SETTINGS-367: the files the page opens are the files the reader opens', () => {
        const opened = (ask: (control: PluginControl) => unknown) => {
            fs.rmSync(configDir(), { recursive: true, force: true });
            /* the wrapper's control has no desk, so it reads the answers file at each ask */
            const { control } = rig('wrapper');
            put('reading-blocks.json', OLD_FOLDERS);
            put('permissions.json', store({}));
            put('reading-consents.json', JSON.stringify({ entries: [] }));
            put('game-folders.json', JSON.stringify({ agreed: {}, declined: {} }));
            const read = vi.spyOn(fs, 'readFileSync');
            ask(control);
            const names = read.mock.calls
                .map(([f]) => String(f))
                .filter(f => path.dirname(f) === configDir())
                .map(f => path.basename(f));
            read.mockRestore();
            return [...new Set(names)].sort();
        };
        const page = opened(c => permissionListing(c));
        const reader = opened(c => c.liveRefused('g'));
        expect(page).toEqual(reader);
        expect(page).toEqual([...FILES].sort());
    });
});

describe('the live reader asks cheaply and fails closed (SETTINGS-367)', () => {
    it('SETTINGS-367: no gate question looks the game folders up again', () => {
        const lookups = vi.fn(() => gameFolderRoots(home, () => {}));
        const { control } = rig('desk', { gameFolders: lookups });
        lookups.mockClear();
        control.liveRefused('g');
        control.gate().problem();
        control.liveSources();
        control.blockedSources();
        expect(lookups).not.toHaveBeenCalled();
    });

    it('SETTINGS-367: a record that cannot be asked is a refusal, never a throw', () => {
        const { control } = rig('desk', {
            runningFolders: {
                problem: () => {
                    throw new Error('boom');
                },
            },
        });
        expect(control.liveRefused('g')).toBe(true);
        expect(control.gate().problem()).toMatch(/boom/);
        expect(control.liveSources()).toEqual([]);
    });

    it('SETTINGS-367: a game no plugin offers, and a build, are refused by a damaged game-folders.json as the gate is', () => {
        const { control } = rig();
        put('game-folders.json', '{ nope');
        expect(control.gameBlocked('nobody-offers-this')).toBe(true);
        expect(control.startJob('g', '~/Games/g', 'player')).toBe(foldersProblemOf(control));
    });
});

describe('a build asks the same question (SETTINGS-296)', () => {
    const folder = '~/Games/g';
    const start = (control: PluginControl) => control.startJob('g', folder, 'player');

    it('SETTINGS-296: the status is Blocked from a Never, a damaged answers file or a damaged store: no build, whoever pressed it', () => {
        const cases: [string, () => void, RegExp][] = [
            ['a Never', () => put('reading-consents.json', answer('never')), /is blocked/],
            ['a damaged answers file', () => put('reading-consents.json', '{ nope'), /damaged/],
            ['a damaged permissions.json', () => put('permissions.json', '{ nope'), /damaged/],
            [
                'the main switch off',
                () => put('permissions.json', store({ read: false })),
                /is blocked/,
            ],
        ];
        for (const [name, make, said] of cases) {
            fs.rmSync(configDir(), { recursive: true, force: true });
            const { control } = rig();
            make();
            expect(start(control), name).toMatch(said);
            expect(control.startJob('g', folder, 'launch'), name).not.toBeNull();
            expect(control.currentJob(), name).toBeNull();
        }
    });

    it('SETTINGS-277, 296: a game that Asks first is still built on the player’s own press', () => {
        const { control } = rig();
        expect(permissionListing(control).games[0]?.status).toBe('asks-first');
        expect(start(control)).toBeNull();
    });

    it('SETTINGS-296: the same for a control with no desk, reading the answers file itself', () => {
        const { control } = rig('wrapper');
        put('reading-consents.json', '{ nope');
        expect(control.gameBlocked('g')).toBe(true);
        put('reading-consents.json', answer('never'));
        expect(control.gameBlocked('g')).toBe(true);
        fs.rmSync(path.join(configDir(), 'reading-consents.json'));
        expect(control.gameBlocked('g')).toBe(false);
    });
});
