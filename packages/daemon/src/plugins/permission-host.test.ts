import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { PERMISSION_FILES, permissionHostOf } from './permission-host.js';

/* What the real control hands the writer (docs/specs/settings.md, SETTINGS-260, 263, 272, 284,
 * 286, #546 finding 10): each part of `permissionHostOf` is held by a test that fails when the part
 * is gone, over files in a temporary home and a real desk with a program attached. */

let home: string;
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-host-'));
    vi.stubEnv('HOME', home);
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const configDir = () => path.join(home, '.config');
const file = (name: string) => path.join(configDir(), name);
const put = (name: string, value: unknown) =>
    fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value));
const read = (name: string) =>
    fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : null;
const answers = {
    entries: [
        { pluginId: 'demo', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: 'allow' },
        { pluginId: 'demo', gameId: 'h', builds: ['b1'], listed: ['b1'], answer: 'allow' },
    ],
};
const agreed = {
    agreed: { 'demo/g': ['/agreed/g'] },
    declined: {},
    files: { 'demo/g': { '/agreed/g': ['g.bin'] } },
};

function rig(opts: { buildFoldersProblem?: string } = {}) {
    fs.mkdirSync(configDir(), { recursive: true });
    const l = loaded();
    const blocks = new ReadingBlocks(configDir(), () => {});
    const consent = new ConsentDesk({
        consents: new ReadingConsents(configDir(), () => {}),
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
    const lines: string[] = [];
    const sources: number[] = [];
    const control = new PluginControl({
        loaded: l,
        fileGrants: grantsFor(configDir(), l),
        startAssetJob: () => ({ done: new Promise(() => {}), cancel: () => {} }),
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks,
        consent,
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: () => sources.push(1),
        onAssetsUpdated: () => {},
        log: line => lines.push(line),
        gameFolders: () => ({
            ...gameFolderRoots(home, () => {}),
            running,
            ...(opts.buildFoldersProblem ? { buildFoldersProblem: opts.buildFoldersProblem } : {}),
        }),
        refreshFolders: () => Promise.resolve(),
    });
    const attach = () =>
        consent.attached({
            gameId: 'g',
            program: 'demo.exe',
            pid: 4123,
            buildId: 'b1',
            started: 'through-gameslate',
        });
    return { control, consent, lines, sources, attach };
}

/* written out here, not taken from the production list: a file dropped from that list must be seen */
const EVERY_FILE = [
    'game-folders.json',
    'permissions.json',
    'plugins.json',
    'reading-blocks.json',
    'reading-consents.json',
];

describe('the files a permission change may write (SETTINGS-284)', () => {
    it('SETTINGS-284: the real list holds every file of the store and of the older GameSlate’s mirror', () => {
        expect([...PERMISSION_FILES].sort()).toEqual(EVERY_FILE);
    });

    it('SETTINGS-284: a Remove that fails on the folders record puts back the answers and the old plugins file', () => {
        const { control, consent, lines } = rig();
        put('reading-consents.json', answers);
        put('plugins.json', { off: { other: ['assets'] } });
        put('game-folders.json', agreed);
        const before = EVERY_FILE.map(read);
        /* the record can be read (the pre-check passes) and then refuses to forget */
        vi.spyOn(RunningFolders.prototype, 'forgetGame').mockImplementation(() => {
            throw new Error('the folders record broke');
        });
        const forgot = vi.spyOn(consent, 'forgotten');
        expect(control.permissions.remove('g')).toMatch(/folders record broke/);
        expect(EVERY_FILE.map(read)).toEqual(before);
        expect(forgot).not.toHaveBeenCalled();
        /* SETTINGS-299: a change rolled back leaves no line in the journal */
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([]);
        vi.restoreAllMocks();
    });
});

describe('Remove through the real control, with a program attached (SETTINGS-272)', () => {
    it('SETTINGS-272: forgets the answers and the agreed folders, tells the desk once, and refreshes it', () => {
        const { control, consent, attach, sources } = rig();
        put('reading-consents.json', answers);
        put('game-folders.json', agreed);
        attach();
        const forgot = vi.spyOn(consent, 'forgotten');
        const refresh = vi.spyOn(consent, 'refresh');
        sources.length = 0;
        expect(control.permissions.remove('g')).toBeNull();
        expect(JSON.parse(read('reading-consents.json') ?? '').entries).toEqual([
            answers.entries[1],
        ]);
        expect(JSON.parse(read('game-folders.json') ?? '')).toEqual({
            agreed: {},
            declined: {},
            files: {},
            declinedFiles: {},
        });
        expect(forgot).toHaveBeenCalledWith('g', 'all');
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(sources).toEqual([1]);
    });

    it('SETTINGS-261: any change that held refreshes the desk once', () => {
        const { control, consent } = rig();
        const refresh = vi.spyOn(consent, 'refresh');
        expect(control.permissions.setLive('g', false)).toBeNull();
        expect(refresh).toHaveBeenCalledTimes(1);
    });
});

describe('the folders record and the PC’s folders (SETTINGS-263, 286)', () => {
    it('SETTINGS-263: with the folders record damaged no change is made, and Remove says why', () => {
        const { control, consent } = rig();
        put('game-folders.json', '{ nope');
        put('reading-consents.json', answers);
        const refresh = vi.spyOn(consent, 'refresh');
        for (const result of [
            control.permissions.setLive('g', false),
            control.permissions.setRead('g', false),
            control.permissions.remove('g'),
        ])
            expect(result).toMatch(/folders you agreed to/);
        expect(read('permissions.json')).toBeNull();
        expect(JSON.parse(read('reading-consents.json') ?? '').entries).toHaveLength(2);
        expect(refresh).not.toHaveBeenCalled();
    });

    it('SETTINGS-286: the writer is told the PC’s folders are not known while it cannot say where they are', () => {
        expect(permissionHostOf(rig().control).foldersKnown()).toBe(true);
        expect(
            permissionHostOf(rig({ buildFoldersProblem: 'no folders yet' }).control).foldersKnown(),
        ).toBe(false);
    });

    it('SETTINGS-263: the writer is told why the folders record cannot be used, and not when it can', () => {
        const { control } = rig();
        expect(permissionHostOf(control).foldersProblem()).toBeNull();
        put('game-folders.json', '{ nope');
        expect(permissionHostOf(control).foldersProblem()).toMatch(/folders you agreed to/);
    });

    it('SETTINGS-286: a maps hold waits while the PC cannot say where its folders are, and takes effect once it can', () => {
        fs.mkdirSync(configDir(), { recursive: true });
        put('plugins.json', { off: { demo: ['assets'] } });
        /* a folder the player agreed to is offered whatever the PC says of its own */
        put('game-folders.json', {
            agreed: { 'demo/g': [path.join(home, 'Games', 'g')] },
            declined: {},
        });
        const waiting = rig({ buildFoldersProblem: 'no folders yet' });
        expect(waiting.control.permissions.reconcile(false)).toBeNull();
        expect(JSON.parse(read('reading-blocks.json') ?? '{}').folders ?? []).toEqual([]);
        const ready = rig();
        expect(ready.control.permissions.reconcile(false)).toBeNull();
        expect(JSON.parse(read('reading-blocks.json') ?? '{}').folders).toHaveLength(1);
    });
});
