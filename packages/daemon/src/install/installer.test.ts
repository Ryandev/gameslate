import fs from 'node:fs';
import { FileGrants, GRANTS_DAMAGED, GRANTS_UNWRITABLE } from '../plugins/file-grants.js';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadQuickJs, readPluginManifest } from '@gameslate/sdk/host';
import type { PluginManifest } from '@gameslate/sdk';
import {
    fakeFetch,
    makeRelease,
    serve,
    type FakeRoute,
    type ReleaseOptions,
} from '../testing/plugin-release.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectForInstall } from '../plugins/loader.js';
import { STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';

const BASE = 'https://github.com/o/gameslate-demo/releases';
const LATEST = `${BASE}/latest/download/manifest.json`;

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/* An installer over a fake network; `latest` publishes a release at the latest-download URL.
 * Reloading reads the installed folders back, as the daemon's loader would. */
function setup(
    opts: {
        inspect?: (dir: string, manifest: PluginManifest) => string | null;
        others?: PluginManifest[];
        /** a version the loader refuses (as for a broken after-assets module) */
        refuse?: string;
        /** false: the tester's build (UPDATES-17) */
        selfUpdates?: boolean;
    } = {},
) {
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    let loaded: Array<{ manifest: PluginManifest; dir: string }> = [];
    const world = { running: [] as string[], reloads: 0 };
    const pluginsDir = path.join(root, 'plugins');
    const reloadNow = () => {
        world.reloads++;
        const installed = fs.existsSync(pluginsDir)
            ? fs.readdirSync(pluginsDir).flatMap(name => {
                  const read = readPluginManifest(path.join(pluginsDir, name));
                  return 'manifest' in read && read.manifest.version !== opts.refuse
                      ? [{ manifest: read.manifest, dir: path.join(pluginsDir, name) }]
                      : [];
              })
            : [];
        loaded = [
            ...(opts.others ?? []).map(m => ({ manifest: m, dir: '/presets/x' })),
            ...installed,
        ];
    };
    reloadNow();
    const grants = new FileGrants(path.join(root, 'config'), () => {});
    const options = (): ConstructorParameters<typeof PluginInstaller>[0] => ({
        root,
        fetch: net.fetch,
        now: () => 1000,
        inspect: (dir, manifest) => opts.inspect?.(dir, manifest) ?? null,
        loaded: () => loaded,
        isRunning: games => games.some(g => world.running.includes(g)),
        reload: () => Promise.resolve(reloadNow()),
        selfUpdates: opts.selfUpdates ?? true,
        fileGrants: grants,
    });
    const make = () => new PluginInstaller(options());
    const latest = (o: ReleaseOptions = {}) => {
        const release = makeRelease(o);
        const tag = `${BASE}/download/v${release.manifest.version}`;
        serve(routes, tag, release);
        routes.set(
            LATEST,
            JSON.stringify({
                ...release.published,
                ...release.unknownKeys,
                bundle: {
                    ...release.published.bundle,
                    url: `${tag}/${release.published.bundle?.url}`,
                },
            }),
        );
        return release;
    };
    return {
        routes,
        net,
        world,
        make,
        options,
        latest,
        installed: () => loaded.filter(p => p.dir.startsWith(root)),
    };
}

const versionIn = (dir: string) => {
    const read = readPluginManifest(dir);
    return 'manifest' in read ? read.manifest.version : null;
};

const versionOn = (id = 'demo') => {
    const read = readPluginManifest(path.join(root, 'plugins', id));
    if ('problem' in read) throw new Error(read.problem);
    return read.manifest.version;
};

async function installLatest(s: ReturnType<typeof setup>, o: ReleaseOptions = {}) {
    s.latest(o);
    const installer = s.make();
    const preview = await installer.preview(LATEST);
    await installer.install(LATEST, preview.sha256);
    return installer;
}

describe('PluginInstaller: adding a plugin by URL', () => {
    it('previews the plugin, its games and permissions without installing anything', async () => {
        const s = setup();
        s.latest({ folders: ['~/Games/Demo'] });
        const preview = await s.make().preview(LATEST);
        expect(preview).toMatchObject({
            kind: 'manifest',
            id: 'demo',
            version: '1.0.0',
            checksum: 'manifest',
            replaces: null,
            games: [{ id: 'demo-game', title: 'Game demo-game' }],
        });
        expect(preview.permissions.map(p => p.key)).toEqual([
            'memory:demo-game:aaaa#game.exe@program',
        ]);
        /* the files it reads are shown apart, in GameSlate's words (FILES-06, 10) */
        expect(preview.files).toEqual([{ folder: '~/Games/Demo', files: 'every file' }]);
        expect(fs.existsSync(path.join(root, 'plugins'))).toBe(false);
        expect(s.net.requests).toEqual([LATEST]);
    });

    it('installs the zip, remembers the URL and reloads', async () => {
        const s = setup();
        const installer = await installLatest(s);
        expect(versionOn()).toBe('1.0.0');
        expect(fs.readFileSync(path.join(root, 'plugins/demo/live.js'), 'utf8')).toContain(
            'demo 1.0.0',
        );
        const saved = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
        expect(saved.plugins.demo).toMatchObject({
            url: LATEST,
            kind: 'manifest',
            version: '1.0.0',
        });
        expect(s.world.reloads).toBe(2);
        expect(installer.info('demo', path.join(root, 'plugins/demo'))).toMatchObject({
            url: LATEST,
            updates: true,
            autoUpdate: true,
            previous: null,
        });
        expect(fs.readdirSync(path.join(root, 'staging'))).toEqual([]);
    });

    it('refuses when the plugin changed since the player looked', async () => {
        const s = setup();
        s.latest();
        const installer = s.make();
        const preview = await installer.preview(LATEST);
        s.latest({ version: '1.0.1' });
        await expect(installer.install(LATEST, preview.sha256)).rejects.toThrow(/changed since/);
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
    });

    it("refuses a zip that doesn't match the manifest's hash", async () => {
        const s = setup();
        const release = s.latest();
        s.routes.set(`${BASE}/download/v1.0.0/demo-1.0.0.zip`, makeRelease({ games: ['x'] }).zip);
        await expect(
            s.make().install(LATEST, release.published.bundle?.sha256 ?? ''),
        ).rejects.toThrow(/sha256/);
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
    });

    it("refuses a zip whose own manifest isn't the published one", async () => {
        const s = setup();
        const release = makeRelease();
        const other = makeRelease({ version: '1.0.1' });
        /* the published manifest names a zip that holds another version */
        const published = {
            ...release.published,
            bundle: { ...other.published.bundle, url: 'z.zip' },
        };
        s.routes.set(LATEST, JSON.stringify(published));
        s.routes.set(`${BASE}/latest/download/z.zip`, other.zip);
        await expect(s.make().install(LATEST, published.bundle.sha256 ?? '')).rejects.toThrow(
            /the zip holds demo 1\.0\.1/,
        );
    });

    it("refuses a plugin the core's checks refuse, or one claiming another plugin's game", async () => {
        const broken = setup({ inspect: () => 'its code says it is other' });
        await expect(installLatest(broken)).rejects.toThrow(/can't load: its code says/);
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        expect(fs.readdirSync(path.join(root, 'staging'))).toEqual([]);
        const owner = makeRelease({ id: 'owner', games: ['demo-game'] }).manifest;
        await expect(installLatest(setup({ others: [owner] }))).rejects.toThrow(
            /owner already provides demo-game/,
        );
    });

    it.each([['~'], ['~/'], ['~/Documents'], ['~/.local/share/Steam'], ['~/.ssh']])(
        'SETTINGS-41, SETTINGS-43: refuses to install a plugin asking to read %s, saying why',
        async folder => {
            const s = setup();
            s.latest({ folders: [folder] });
            const installer = s.make();
            await expect(installer.preview(LATEST)).rejects.toThrow(
                /folders.*(starting with ~\/|not a game folder|Steam's settings|SSH keys)/,
            );
            await expect(installer.install(LATEST, 'a'.repeat(64))).rejects.toThrow(/folders/);
            expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        },
    );

    /* review 2026-12-12: the schema passes ~/Games/Demo; only the core's own check, run on
     * the PC's folders, sees where it leads */
    it('SETTINGS-42, SETTINGS-43: refuses a plugin whose game folder links to ~ on this PC, through the real checks', async () => {
        const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-')));
        try {
            fs.mkdirSync(path.join(home, 'Games'));
            fs.symlinkSync(home, path.join(home, 'Games/Demo'));
            const quickJs = await loadQuickJs();
            const gameFolders = gameFolderRoots(home, () => {});
            const s = setup({
                inspect: (dir, manifest) =>
                    inspectForInstall(quickJs, dir, manifest, {
                        coreVersion: '9.9.9',
                        log: () => {},
                        gameFolders,
                    }),
            });
            await expect(installLatest(s, { folders: ['~/Games/Demo'] })).rejects.toThrow(
                "demo 1.0.0 can't load: asks to read ~/Games/Demo, a link to ~: your whole home folder",
            );
            expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });

    it('says what a preview would replace: a built-in plugin or an installed one', async () => {
        const preset = setup({ others: [makeRelease().manifest] });
        preset.latest({ version: '1.1.0' });
        expect((await preset.make().preview(LATEST)).replaces).toEqual({
            version: '1.0.0',
            preset: true,
        });
        fs.rmSync(root, { recursive: true, force: true });
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-'));
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        expect((await installer.preview(LATEST)).replaces).toEqual({
            version: '1.0.0',
            preset: false,
        });
    });

    it('leaves no folder and no record when the core refuses a first install', async () => {
        const s = setup({ refuse: '1.0.0' });
        await expect(installLatest(s)).rejects.toThrow(/didn't load/);
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        expect(fs.existsSync(path.join(root, 'previous/demo'))).toBe(false);
        const saved = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
        expect(saved.plugins).toEqual({});
        expect(s.installed()).toEqual([]);
    });

    it('keeps auto-update off when the player adds the same plugin again', async () => {
        const s = setup();
        const installer = await installLatest(s);
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0' });
        const preview = await installer.preview(LATEST);
        await installer.install(LATEST, preview.sha256);
        expect(versionOn()).toBe('1.1.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.autoUpdate).toBe(false);
    });

    /* Review fix: the record of installs was a plain object, so `constructor` found
     * Object.prototype's and a first install of a plugin by that id kept a broken "previous" */
    it("treats an id like `constructor` as any other, not as the record's prototype", async () => {
        const s = setup();
        const installer = s.make();
        await expect(installer.rollback('constructor')).rejects.toThrow(/wasn't added by URL/);
        expect(installer.info('constructor', path.join(root, 'plugins/constructor'))).toBeNull();
        await installLatest(s, { id: 'constructor', games: ['c-game'] });
        const again = s.make();
        expect(again.damaged).toBeNull();
        expect(again.info('constructor', path.join(root, 'plugins/constructor'))).toMatchObject({
            previous: null,
            autoUpdate: true,
        });
    });

    it('installs a plain zip, using no update checks', async () => {
        const s = setup();
        const release = makeRelease();
        const zipUrl = 'https://example.com/demo.zip';
        s.routes.set(zipUrl, release.zip);
        const installer = s.make();
        const preview = await installer.preview(zipUrl);
        expect([preview.kind, preview.checksum]).toEqual(['zip', 'none']);
        await installer.install(zipUrl, preview.sha256);
        expect(versionOn()).toBe('1.0.0');
        s.net.requests.length = 0;
        await installer.checkForUpdates();
        expect(s.net.requests).toEqual([]);
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.updates).toBe(false);
    });
});

describe('PluginInstaller: updates', () => {
    it("UPDATES-17: in the tester's build an update waits for the player's Update tap", async () => {
        const s = setup({ selfUpdates: false });
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        const update = installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(update).toMatchObject({ version: '1.1.0', automatic: false });
        await installer.update('demo', update?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
    });

    it('installs a newer version with the same permissions by itself', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))).toMatchObject({
            previous: '1.0.0',
            update: null,
        });
    });

    it('installs one asking for fewer permissions by itself too', async () => {
        const s = setup();
        const installer = await installLatest(s, { games: ['a', 'b'] });
        s.latest({ version: '1.1.0', games: ['a'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it("waits while one of the plugin's games runs, then installs", async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        s.world.running = ['demo-game'];
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.update).toMatchObject({
            version: '1.1.0',
            wants: [],
            waitingForGame: true,
        });
        s.world.running = [];
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('holds a version asking for more permissions until the player confirms', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0', games: ['demo-game', 'new-game'] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        const update = installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(update?.wants.map(p => p.label)).toEqual([
            'Read the memory of game.exe (Game new-game, build aaaa), when you launch it through GameSlate',
        ]);
        expect(update?.waitingForGame).toBe(false);
        expect(update?.automatic).toBe(false);
        await installer.update('demo', update?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
    });

    it('FILES-07, FILES-10: installing accepts the files shown; an update adding a folder waits for a yes to it alone', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        const installedNow = s.installed()[0]?.manifest;
        if (!installedNow) throw new Error('not installed');
        expect(grants.getUnaccepted(installedNow)).toEqual([]);
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo', '~/Games/More'] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        const update = installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(update?.wants.map(p => p.label)).toEqual([
            'Read every file in ~/Games/More to build maps',
        ]);
        expect(update?.automatic).toBe(false);
        await installer.update('demo', update?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
        const updated = s.installed()[0]?.manifest;
        if (!updated) throw new Error('not installed');
        expect(grants.getUnaccepted(updated)).toEqual([]);
    });

    it('FILES-08, FILES-13: an update found before its file lines were listed shows them before a yes', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        const seen = installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(seen?.wants).toEqual([]);
        /* the record lost (or never written by an older core) after the player looked */
        fs.rmSync(path.join(root, 'config', 'plugin-files.json'));
        await expect(installer.update('demo', seen?.sha256 ?? '')).rejects.toThrow(
            /changed since you looked/,
        );
        expect(versionOn()).toBe('1.0.0');
        expect(fs.existsSync(path.join(root, 'config', 'plugin-files.json'))).toBe(false);
        expect(
            installer
                .info('demo', path.join(root, 'plugins/demo'))
                ?.update?.wants.map(w => w.label),
        ).toEqual(['Read every file in ~/Games/Demo to build maps']);
    });

    it('FILES-10: an update installing itself accepts nothing', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        /* a record it can't read: the update asked nothing new when found, so it installs
         * itself, and writes nothing to the record */
        const record = path.join(root, 'config', 'plugin-files.json');
        fs.writeFileSync(record, '{');
        await installer.setAutoUpdate('demo', true);
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.checkError).toBeNull();
        expect(fs.readFileSync(record, 'utf8')).toBe('{');
    });

    it('FILES-10: a file line allowed elsewhere after the check no longer holds the update', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo', '~/Games/More'] });
        await installer.checkForUpdates();
        const info = () => installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(info()?.wants).toHaveLength(1);
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        const pending = makeRelease({
            version: '1.1.0',
            folders: ['~/Games/Demo', '~/Games/More'],
        });
        grants.acceptAll(pending.manifest);
        expect(info()?.wants).toEqual([]);
    });

    it('FILES-07: a damaged record of allowed files fails the check and refuses an install before it changes anything', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        const record = path.join(root, 'config', 'plugin-files.json');
        fs.writeFileSync(record, '{');
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.checkError).toBe(
            GRANTS_DAMAGED,
        );
        const preview = await installer.preview(LATEST);
        await expect(installer.install(LATEST, preview.sha256)).rejects.toThrow(GRANTS_DAMAGED);
        expect(versionOn()).toBe('1.0.0');
        expect(fs.readFileSync(record, 'utf8')).toBe('{');
    });

    it('FILES-10: a folder dropped asks nothing: the update installs itself', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo', '~/Games/More'] });
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('FILES-13: a plugin installed before the files were recorded lists them at its next update', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        fs.rmSync(path.join(root, 'config', 'plugin-files.json'));
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(
            installer
                .info('demo', path.join(root, 'plugins/demo'))
                ?.update?.wants.map(p => p.label),
        ).toEqual(['Read every file in ~/Games/Demo to build maps']);
    });

    /* The 2026-12-19 security audit's Note 1: a yes given to one plugin covered another later
     * under the same id, so its update could add that file line and install itself. */
    const wantsOfUpdate = (installer: PluginInstaller) =>
        installer.info('demo', path.join(root, 'plugins/demo'))?.update?.wants.map(w => w.label);

    it('FILES-22: removing a plugin forgets its files; one added later under its id asks for them again', async () => {
        const s = setup();
        const record = path.join(root, 'config', 'plugin-files.json');
        const first = await installLatest(s, { folders: ['~/Games/Demo'] });
        expect(fs.readFileSync(record, 'utf8')).toContain('~/Games/Demo');
        await first.remove('demo');
        expect(JSON.parse(fs.readFileSync(record, 'utf8'))).toEqual({ accepted: {} });
        /* another plugin under the same id, reading elsewhere; its update adds the old line */
        const second = await installLatest(s, { folders: ['~/Games/Other'] });
        s.latest({ version: '1.1.0', folders: ['~/Games/Other', '~/Games/Demo'] });
        await second.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(wantsOfUpdate(second)).toEqual(['Read every file in ~/Games/Demo to build maps']);
    });

    it("FILES-22: a plugin added by URL takes none of the files its id's earlier plugin was allowed", async () => {
        const s = setup();
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        /* a built-in plugin under the same id, its files allowed */
        grants.acceptAll(makeRelease({ folders: ['~/Games/Demo'] }).manifest);
        const installer = await installLatest(s, { folders: ['~/Games/Other'] });
        s.latest({ version: '1.1.0', folders: ['~/Games/Other', '~/Games/Demo'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(wantsOfUpdate(installer)).toEqual(['Read every file in ~/Games/Demo to build maps']);
    });

    it("FILES-22: a record that can't be read refuses the removal before anything goes", async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        const record = path.join(root, 'config', 'plugin-files.json');
        fs.writeFileSync(record, '{');
        await expect(installer.remove('demo')).rejects.toThrow(GRANTS_DAMAGED);
        expect(versionOn()).toBe('1.0.0');
        expect(fs.readFileSync(record, 'utf8')).toBe('{');
    });

    it("FILES-22: a plugin added by URL whose yes can't be saved is covered by no earlier one", async () => {
        const s = setup();
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        grants.acceptAll(makeRelease({ folders: ['~/Games/Demo'] }).manifest);
        s.latest({ folders: ['~/Games/Other'] });
        const failing = new PluginInstaller({
            ...s.options(),
            fileGrants: {
                findUnaccepted: m => grants.findUnaccepted(m),
                getUnaccepted: m => grants.getUnaccepted(m),
                forget: id => grants.forget(id),
                problem: () => grants.problem(),
                acceptAll: () => {
                    throw new Error('disk full');
                },
            },
        });
        const preview = await failing.preview(LATEST);
        await expect(failing.install(LATEST, preview.sha256)).rejects.toThrow(/weren't saved/);
        expect(versionOn()).toBe('1.0.0');
        expect(
            JSON.parse(fs.readFileSync(path.join(root, 'config', 'plugin-files.json'), 'utf8')),
        ).toEqual({
            accepted: {},
        });
    });

    it("FILES-22: a record that can't be written refuses the removal before anything goes", async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        const config = path.join(root, 'config');
        fs.chmodSync(config, 0o500);
        try {
            await expect(installer.remove('demo')).rejects.toThrow(GRANTS_UNWRITABLE);
        } finally {
            fs.chmodSync(config, 0o700);
        }
        expect(versionOn()).toBe('1.0.0');
    });

    it('FILES-22: a built-in plugin that comes back when the one replacing it is removed asks again', async () => {
        const preset = makeRelease({ folders: ['~/Games/Demo'] }).manifest;
        const s = setup({ others: [preset] });
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        grants.acceptAll(preset);
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        await installer.remove('demo');
        expect(grants.getUnaccepted(preset)).toHaveLength(1);
    });

    it('FILES-22: a plugin added from another URL under the id offers no rollback to the one it replaced', async () => {
        const s = setup();
        await installLatest(s, { folders: ['~/Games/Demo'] });
        const other = 'https://github.com/x/gameslate-other/releases/latest/download/manifest.json';
        const release = makeRelease({ version: '2.0.0', folders: ['~/Games/Other'] });
        const tag = 'https://github.com/x/gameslate-other/releases/download/v2.0.0';
        serve(s.routes, tag, release);
        s.routes.set(
            other,
            JSON.stringify({
                ...release.published,
                bundle: {
                    ...release.published.bundle,
                    url: `${tag}/${release.published.bundle?.url}`,
                },
            }),
        );
        const installer = s.make();
        const preview = await installer.preview(other);
        await installer.install(other, preview.sha256);
        expect(versionOn()).toBe('2.0.0');
        await expect(installer.rollback('demo')).rejects.toThrow(/no earlier version/);
    });

    it('FILES-22: hiding a built-in plugin keeps the files it was allowed', async () => {
        const preset = makeRelease({ id: 'n64', games: ['mk64'], folders: ['~/Games/N64'] });
        const s = setup({ others: [preset.manifest] });
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        grants.acceptAll(preset.manifest);
        await s.make().setHidden('n64', true);
        expect(grants.getUnaccepted(preset.manifest)).toEqual([]);
    });

    /* "Closing the sandbox" item 4: matching another process is a new permission */
    it('holds a version that reads another build until the player confirms', async () => {
        const s = setup();
        const installer = await installLatest(s, {
            builds: [{ id: 'aaaa', name: 'game.exe', kind: 'program' }],
        });
        s.latest({ version: '1.1.0', builds: [{ id: 'bbbb', name: 'firefox', kind: 'program' }] });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(
            installer.info('demo', path.join(root, 'plugins/demo'))?.update?.wants.map(p => p.key),
        ).toEqual(['memory:demo-game:bbbb#firefox@program']);
    });

    /* Review fix: the player confirmed 1.1, a check found 1.2 (more permissions) before the tap
     * reached the daemon, and the tap installed 1.2 */
    it('installs only the update the player saw', async () => {
        const s = setup();
        const installer = await installLatest(s);
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        const seen = installer.info('demo', path.join(root, 'plugins/demo'))?.update?.sha256 ?? '';
        s.latest({ version: '1.2.0', folders: ['~/Games/Demo'] });
        await installer.checkForUpdates();
        await expect(installer.update('demo', seen)).rejects.toThrow(/changed since you looked/);
        expect(versionOn()).toBe('1.0.0');
    });

    /* Review fix: a broken automatic update was downloaded again every minute */
    it('does not retry a failed automatic update until another is published', async () => {
        const s = setup({
            inspect: dir => (dir.includes('demo') && versionIn(dir) === '1.1.0' ? 'broken' : null),
        });
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.checkError).toMatch(
            /broken/,
        );
        s.net.requests.length = 0;
        await installer.applyWaitingUpdates();
        await installer.checkForUpdates();
        expect(s.net.requests).toEqual([LATEST]);
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.checkError).toMatch(
            /broken/,
        );
        s.latest({ version: '1.1.1' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.1');
    });

    /* Review fix: a version the loader refused (its after-assets module, say) stayed installed
     * but vanished from the cog, with no Remove or rollback */
    it('undoes an update the core then refuses to load', async () => {
        const s = setup({ refuse: '1.1.0' });
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(s.installed().map(p => p.manifest.version)).toEqual(['1.0.0']);
        const info = installer.info('demo', path.join(root, 'plugins/demo'));
        expect(info?.checkError).toMatch(/didn't load/);
        expect(info?.previous).toBeNull();
    });

    it('leaves updates for the player when auto-update is off', async () => {
        const s = setup();
        const installer = await installLatest(s);
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.update?.version).toBe(
            '1.1.0',
        );
    });

    it('ignores the same or an older version, and reports a failed check', async () => {
        const s = setup();
        const installer = await installLatest(s, { version: '1.2.0' });
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.update).toBeNull();
        s.routes.delete(LATEST);
        await installer.checkForUpdates();
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.checkError).toMatch(
            /HTTP 404/,
        );
    });

    it('reports a URL that now serves a zip, or another plugin, and installs neither', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.routes.set(LATEST, makeRelease({ version: '1.1.0' }).zip);
        await installer.checkForUpdates();
        const info = () => installer.info('demo', path.join(root, 'plugins/demo'));
        expect(info()?.checkError).toMatch(/now serves a zip/);
        s.latest({ id: 'other', version: '2.0.0' });
        await installer.checkForUpdates();
        expect(info()?.checkError).toMatch(/now serves other/);
        expect(info()?.update).toBeNull();
        expect(versionOn()).toBe('1.0.0');
    });

    /* "Closing the sandbox": with `extract` out of the manifest schema, no update (automatic or
     * confirmed) can bring in code outside the sandbox */
    it('refuses an update that adds an extract module, keeping the version in use', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0', extract: true });
        await installer.checkForUpdates();
        const info = installer.info('demo', path.join(root, 'plugins/demo'));
        expect(info?.checkError).toMatch(/Unrecognized key.*'extract'/);
        expect(info?.update).toBeNull();
        expect(versionOn()).toBe('1.0.0');
    });

    it('refuses to preview or install a plugin with an extract module', async () => {
        const s = setup();
        s.latest({ extract: true });
        const installer = s.make();
        await expect(installer.preview(LATEST)).rejects.toThrow(/Unrecognized key.*'extract'/);
        await expect(installer.install(LATEST, 'a'.repeat(64))).rejects.toThrow(
            /Unrecognized key.*'extract'/,
        );
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
    });

    it("saves a pending update with its zip's absolute URL and sha256", async () => {
        const s = setup();
        const installer = await installLatest(s);
        await installer.setAutoUpdate('demo', false);
        /* the manifest names its zip relative to itself, as `--release` writes it */
        const release = makeRelease({ version: '1.1.0' });
        s.routes.set(LATEST, JSON.stringify(release.published));
        await installer.checkForUpdates();
        const saved = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
        expect(saved.plugins.demo.pending.bundle).toEqual({
            url: `${BASE}/latest/download/demo-1.1.0.zip`,
            sha256: release.published.bundle?.sha256,
        });
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.update?.sha256).toBe(
            release.published.bundle?.sha256,
        );
    });
});

describe('PluginInstaller: rollback, remove, hide', () => {
    it('rolls back to the kept version, and does not reinstall the one it left', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        await installer.rollback('demo');
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.previous).toBe('1.1.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        /* still offered, for the player to choose */
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.update?.version).toBe(
            '1.1.0',
        );
        s.latest({ version: '1.2.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
    });

    it('refuses a rollback with no earlier version', async () => {
        const installer = await installLatest(setup());
        await expect(installer.rollback('demo')).rejects.toThrow(/no earlier version/);
    });

    /* Review fix: a rollback whose kept folder had gone left the version in use in staging */
    it('refuses a rollback whose kept folder is gone, leaving the version in use', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        fs.rmSync(path.join(root, 'previous/demo'), { recursive: true });
        await expect(installer.rollback('demo')).rejects.toThrow(/missing on disk/);
        expect(versionOn()).toBe('1.1.0');
    });

    it('keeps no earlier version when its folder was already gone', async () => {
        const s = setup();
        const installer = await installLatest(s);
        fs.rmSync(path.join(root, 'plugins/demo'), { recursive: true });
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(installer.info('demo', path.join(root, 'plugins/demo'))?.previous).toBeNull();
    });

    it('removes an installed plugin and its kept version', async () => {
        const s = setup();
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        await installer.remove('demo');
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        expect(fs.existsSync(path.join(root, 'previous/demo'))).toBe(false);
        expect(s.installed()).toEqual([]);
        await expect(installer.remove('demo')).rejects.toThrow(/wasn't added by URL/);
    });

    it('hides a preset and shows it again, and nothing else', async () => {
        const s = setup({ others: [makeRelease({ id: 'n64', games: ['mk64'] }).manifest] });
        const installer = s.make();
        await expect(installer.setHidden('other', true)).rejects.toThrow(/isn't a built-in/);
        await expect(installer.setHidden('n64', false)).rejects.toThrow(/isn't hidden/);
        await installer.setHidden('n64', true);
        expect([...installer.hiddenIds()]).toEqual(['n64']);
        expect([...s.make().hiddenIds()]).toEqual(['n64']);
        await installer.setHidden('n64', false);
        expect([...installer.hiddenIds()]).toEqual([]);
        expect(s.world.reloads).toBe(3);
    });

    it('is a preset, not an install, when the loaded copy comes from another folder', async () => {
        const installer = await installLatest(setup());
        expect(installer.info('demo', '/presets/demo')).toBeNull();
    });

    it.each([
        ['a version compareVersions cannot order', { version: '1.x' }],
        ['a skipped version of another form', { skipVersion: 'latest' }],
        ['a failed sha256 that is not one', { failedSha256: 'abc' }],
    ])('counts a record with %s as damaged', async (_what, change) => {
        const s = setup();
        await installLatest(s);
        const file = path.join(root, STATE_FILE);
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        saved.plugins.demo = { ...saved.plugins.demo, ...change };
        fs.writeFileSync(file, JSON.stringify(saved));
        expect(s.make().damaged).toMatch(/installed\.json is damaged/);
    });

    it('refuses every change while its record is damaged', async () => {
        fs.writeFileSync(path.join(root, STATE_FILE), '{"plugins": 1}');
        const installer = setup().make();
        expect(installer.damaged).toMatch(/installed\.json is damaged/);
        await expect(installer.setHidden('x', true)).rejects.toThrow(/plugin installs are off/);
    });
});
