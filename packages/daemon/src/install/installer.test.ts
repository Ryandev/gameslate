import { createHash } from 'node:crypto';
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
import { ConsentDesk } from '../attach/consent-desk.js';
import { forgetWithGrants } from '../plugins/found-folders.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents, type ConsentEntry } from '../attach/reading-consents.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectForInstall } from '../plugins/loader.js';
import { STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';
import type { KnownEntry } from './known-plugins.js';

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
        /** the core's index of known plugins (SETTINGS-86) */
        known?: KnownEntry[];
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
        ...(opts.known ? { known: opts.known } : {}),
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

/* the keys a card showed (SETTINGS-122) */
const keysOf = (wants: ReadonlyArray<{ key: string }> | undefined): string[] =>
    (wants ?? []).map(w => w.key);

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
        await installer.update('demo', update?.sha256 ?? '', keysOf(update?.wants));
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
        await installer.update('demo', update?.sha256 ?? '', keysOf(update?.wants));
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
        await installer.update('demo', update?.sha256 ?? '', keysOf(update?.wants));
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
        await expect(
            installer.update('demo', seen?.sha256 ?? '', keysOf(seen?.wants)),
        ).rejects.toThrow(/changed since you looked/);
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

    it('SETTINGS-122: an update takes no file line the card did not show, even one the record held when it was drawn', async () => {
        const s = setup();
        const installer = await installLatest(s, { folders: ['~/Games/Demo'] });
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0', folders: ['~/Games/Demo', '~/Games/More'] });
        await installer.checkForUpdates();
        const info = () => installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        const pending = makeRelease({
            version: '1.1.0',
            folders: ['~/Games/Demo', '~/Games/More'],
        });
        /* allowed elsewhere: the card drawn now shows no line ... */
        grants.acceptAll(pending.manifest);
        const drawn = info();
        expect(drawn?.wants).toEqual([]);
        /* ... then the record is forgotten before the tap, which brings the line back */
        grants.forget('demo');
        /* the folder it already read stays allowed: only the new one comes back */
        grants.acceptAll(makeRelease({ folders: ['~/Games/Demo'] }).manifest);
        await expect(
            installer.update('demo', drawn?.sha256 ?? '', keysOf(drawn?.wants)),
        ).rejects.toThrow(/changed since you looked/);
        expect(versionOn()).toBe('1.0.0');
        /* shown the line, the yes takes it */
        const again = info();
        expect(again?.wants).toHaveLength(1);
        await installer.update('demo', again?.sha256 ?? '', keysOf(again?.wants));
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-122: an update takes no memory permission the card did not show', async () => {
        const s = setup();
        const installer = await installLatest(s, {});
        await installer.setAutoUpdate('demo', false);
        s.latest({ version: '1.1.0', games: ['demo-game', 'extra'] });
        await installer.checkForUpdates();
        const seen = installer.info('demo', path.join(root, 'plugins/demo'))?.update;
        expect(seen?.wants.map(w => w.key)).toEqual([expect.stringMatching(/^memory:extra:/)]);
        await expect(installer.update('demo', seen?.sha256 ?? '', [])).rejects.toThrow(
            /changed since you looked/,
        );
        expect(versionOn()).toBe('1.0.0');
        await installer.update('demo', seen?.sha256 ?? '', keysOf(seen?.wants));
        expect(versionOn()).toBe('1.1.0');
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
        await expect(installer.update('demo', seen, [])).rejects.toThrow(
            /changed since you looked/,
        );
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

/* a plugin of the core's index: the release the pin names, served where the pin says */
const pinOf = (o: ReleaseOptions = {}) => {
    const release = makeRelease({ id: 'demo', ...o });
    const version = release.manifest.version;
    const url = `${BASE}/download/v${version}/demo-${version}.zip`;
    const entry: KnownEntry = {
        id: 'demo',
        repo: 'o/gameslate-demo',
        version,
        url,
        sha256: createHash('sha256').update(release.zip).digest('hex'),
        manifest: release.manifest,
    };
    return { release, entry };
};

describe('PluginInstaller: known plugins (#36)', () => {
    it('SETTINGS-89: lists an index plugin only while no copy is loaded or recorded', async () => {
        const { entry, release } = pinOf();
        const loadedElsewhere = setup({ known: [entry], others: [release.manifest] });
        expect(loadedElsewhere.make().knownList()).toEqual([]);
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        expect(installer.knownList().map(k => [k.id, k.version, k.sha256])).toEqual([
            ['demo', '1.0.0', entry.sha256],
        ]);
        await installer.installKnown('demo', entry.sha256, []);
        expect(installer.knownList()).toEqual([]);
        await expect(installer.installKnown('demo', entry.sha256, [])).rejects.toThrow(
            /already installed/,
        );
    });

    it('SETTINGS-89: a plugin recorded as installed is not listed even while it is not loaded', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        await s.make().installKnown('demo', entry.sha256, []);
        /* the loader refused it (a newer sdk, say): the record and folder stay */
        const refused = setup({ known: [entry], refuse: '1.0.0' });
        expect(refused.make().knownList()).toEqual([]);
    });

    it('SETTINGS-91: fetches the pinned zip and nothing else, kept as an index install (SETTINGS-93)', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        await installer.installKnown('demo', entry.sha256, []);
        expect(s.net.requests).toEqual([entry.url]);
        expect(versionOn()).toBe('1.0.0');
        const saved = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
        expect(saved.plugins.demo).toMatchObject({
            kind: 'index',
            url: entry.url,
            autoUpdate: false,
            previous: null,
        });
        /* never looked at again by itself, and nothing to go back to */
        await installer.checkForUpdates();
        expect(s.net.requests).toEqual([entry.url]);
        await expect(installer.rollback('demo')).rejects.toThrow(/no earlier version/);
        expect(installer.info('demo', path.join(root, 'plugins', 'demo'))).toMatchObject({
            updates: false,
            autoUpdate: false,
            index: null,
        });
    });

    it("SETTINGS-91: follows a redirect to GitHub's CDN, and refuses one to any other host", async () => {
        const { entry, release } = pinOf();
        const cdn = 'https://objects.githubusercontent.com/signed/demo-1.0.0.zip';
        const ok = setup({ known: [entry] });
        ok.routes.set(entry.url, { location: cdn });
        ok.routes.set(cdn, release.zip);
        await ok.make().installKnown('demo', entry.sha256, []);
        expect(versionOn()).toBe('1.0.0');
        fs.rmSync(path.join(root, 'plugins'), { recursive: true, force: true });
        fs.rmSync(path.join(root, STATE_FILE));
        const bad = setup({ known: [entry] });
        bad.routes.set(entry.url, { location: 'https://evil.example.com/demo.zip' });
        bad.routes.set('https://evil.example.com/demo.zip', release.zip);
        await expect(bad.make().installKnown('demo', entry.sha256, [])).rejects.toThrow(/refused/);
        for (const other of [
            'https://raw.githubusercontent.com/o/r/demo.zip',
            'https://github.com:8443/o/r/demo.zip',
        ]) {
            const w = setup({ known: [entry] });
            w.routes.set(entry.url, { location: other });
            w.routes.set(other, release.zip);
            await expect(w.make().installKnown('demo', entry.sha256, [])).rejects.toThrow(
                /refused/,
            );
        }
        expect(bad.net.requests).toEqual([entry.url]);
    });

    it("SETTINGS-92, 97: bytes or a manifest that are not the index's install nothing and leave nothing", async () => {
        const { entry } = pinOf();
        const other = makeRelease({ id: 'demo', games: ['another'] });
        const wrongBytes = setup({ known: [entry] });
        wrongBytes.routes.set(entry.url, other.zip);
        await expect(wrongBytes.make().installKnown('demo', entry.sha256, [])).rejects.toThrow(
            /sha256/,
        );
        /* the right hash for a zip whose manifest asks for something else */
        const lying: KnownEntry = {
            ...entry,
            sha256: createHash('sha256').update(other.zip).digest('hex'),
        };
        const s = setup({ known: [lying] });
        s.routes.set(entry.url, other.zip);
        await expect(s.make().installKnown('demo', lying.sha256, [])).rejects.toThrow(
            /differs|holds/,
        );
        for (const world of [wrongBytes, s]) {
            expect(world.installed()).toEqual([]);
        }
        expect(fs.existsSync(path.join(root, STATE_FILE))).toBe(false);
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
    });

    it('SETTINGS-97: with no network it says why and leaves no folder and no record', async () => {
        const { entry } = pinOf();
        const s = setup({ known: [entry] });
        await expect(s.make().installKnown('demo', entry.sha256, [])).rejects.toThrow(/HTTP 404/);
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
        expect(fs.existsSync(path.join(root, STATE_FILE))).toBe(false);
    });

    it('SETTINGS-89, 90: installs only what the player was shown, and only a plugin the core knows', async () => {
        const { entry } = pinOf();
        const s = setup({ known: [entry] });
        const installer = s.make();
        await expect(installer.installKnown('demo', 'b'.repeat(64), [])).rejects.toThrow(/changed/);
        await expect(installer.installKnown('nope', entry.sha256, [])).rejects.toThrow(/know/);
        expect(s.net.requests).toEqual([]);
    });

    it('SETTINGS-95: offers a newer pin with what it adds, installs it when confirmed, never an older one', async () => {
        const first = pinOf();
        const s = setup({ known: [first.entry] });
        s.routes.set(first.entry.url, first.release.zip);
        const installer = s.make();
        await installer.installKnown('demo', first.entry.sha256, []);
        const dir = path.join(root, 'plugins', 'demo');
        const newer = pinOf({ version: '1.1.0', games: ['demo-game', 'extra'] });
        const ahead = setup({ known: [newer.entry] });
        ahead.routes.set(newer.entry.url, newer.release.zip);
        const again = ahead.make();
        const offered = again.info('demo', dir)?.index;
        expect(offered).toMatchObject({ version: '1.1.0', sha256: newer.entry.sha256 });
        expect(offered?.wants.map(w => w.key)).toEqual([expect.stringMatching(/^memory:extra:/)]);
        expect(ahead.net.requests).toEqual([]);
        await again.installKnown('demo', newer.entry.sha256, keysOf(offered?.wants));
        expect(versionOn()).toBe('1.1.0');
        expect(again.info('demo', dir)?.index).toBeNull();
        /* an older pin than the one held is neither offered nor installable */
        const older = setup({ known: [first.entry] });
        const back = older.make();
        expect(back.info('demo', dir)?.index).toBeNull();
        await expect(back.installKnown('demo', first.entry.sha256, [])).rejects.toThrow(
            /already installed/,
        );
        expect(older.net.requests).toEqual([]);
    });

    it("SETTINGS-122: a newer pin takes no file line its card didn't show", async () => {
        const first = pinOf();
        const s = setup({ known: [first.entry] });
        s.routes.set(first.entry.url, first.release.zip);
        await s.make().installKnown('demo', first.entry.sha256, []);
        const newer = pinOf({ version: '1.1.0', folders: ['~/Games/More'] });
        const ahead = setup({ known: [newer.entry] });
        ahead.routes.set(newer.entry.url, newer.release.zip);
        const installer = ahead.make();
        const dir = path.join(root, 'plugins', 'demo');
        const grants = new FileGrants(path.join(root, 'config'), () => {});
        /* the line was allowed elsewhere when the card was drawn, and forgotten before the tap */
        grants.acceptAll(newer.release.manifest);
        const drawn = installer.info('demo', dir)?.index;
        expect(drawn?.wants).toEqual([]);
        grants.forget('demo');
        await expect(
            installer.installKnown('demo', newer.entry.sha256, keysOf(drawn?.wants)),
        ).rejects.toThrow(/changed since you looked/);
        expect(versionOn()).toBe('1.0.0');
        const again = installer.info('demo', dir)?.index;
        expect(again?.wants).toHaveLength(1);
        await installer.installKnown('demo', newer.entry.sha256, keysOf(again?.wants));
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-122: a newer pin takes no memory permission its card did not show', async () => {
        const first = pinOf();
        const s = setup({ known: [first.entry] });
        s.routes.set(first.entry.url, first.release.zip);
        await s.make().installKnown('demo', first.entry.sha256, []);
        const newer = pinOf({ version: '1.1.0', games: ['demo-game', 'extra'] });
        const ahead = setup({ known: [newer.entry] });
        ahead.routes.set(newer.entry.url, newer.release.zip);
        const installer = ahead.make();
        /* a card drawn before another screen rolled the plugin back showed nothing added */
        await expect(installer.installKnown('demo', newer.entry.sha256, [])).rejects.toThrow(
            /changed since you looked/,
        );
        expect(versionOn()).toBe('1.0.0');
        expect(ahead.net.requests).toEqual([]);
    });

    it('SETTINGS-96: removing it returns it to the known list', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        await installer.installKnown('demo', entry.sha256, []);
        await installer.remove('demo');
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
        expect(installer.knownList().map(k => k.id)).toEqual(['demo']);
    });

    it('SETTINGS-89, 96: a hidden preset is listed and installs; it stays hidden after Remove, and is not unhidden over the installed copy', async () => {
        const { entry, release } = pinOf();
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({ plugins: {}, hidden: ['demo'] }),
        );
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        expect(installer.knownList().map(k => k.id)).toEqual(['demo']);
        await installer.installKnown('demo', entry.sha256, []);
        await expect(installer.setHidden('demo', false)).rejects.toThrow(
            'remove the installed copy of demo first',
        );
        await installer.remove('demo');
        expect([...installer.hiddenIds()]).toEqual(['demo']);
        expect(installer.knownList().map(k => k.id)).toEqual(['demo']);
    });

    it('SETTINGS-97: a refused update of an index install leaves the version in use and its record', async () => {
        const first = pinOf();
        const s = setup({ known: [first.entry] });
        s.routes.set(first.entry.url, first.release.zip);
        await s.make().installKnown('demo', first.entry.sha256, []);
        const before = fs.readFileSync(path.join(root, STATE_FILE), 'utf8');
        const newer = pinOf({ version: '1.1.0' });
        const ahead = setup({ known: [newer.entry] });
        ahead.routes.set(newer.entry.url, first.release.zip);
        await expect(ahead.make().installKnown('demo', newer.entry.sha256, [])).rejects.toThrow(
            /sha256/,
        );
        expect(versionOn()).toBe('1.0.0');
        expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).toBe(before);
    });

    it('SETTINGS-97: a known plugin the loader will not load is undone, leaving nothing', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry], refuse: '1.0.0' });
        s.routes.set(entry.url, release.zip);
        await expect(s.make().installKnown('demo', entry.sha256, [])).rejects.toThrow(
            /didn't load/,
        );
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
        expect(
            s
                .make()
                .knownList()
                .map(k => k.id),
        ).toEqual(['demo']);
    });

    it('SETTINGS-97: an unreachable network says what the network said', async () => {
        const { entry } = pinOf();
        const s = setup({ known: [entry] });
        const down = new PluginInstaller({
            ...s.options(),
            fetch: () => Promise.reject(new Error('getaddrinfo ENOTFOUND github.com')),
        });
        await expect(down.installKnown('demo', entry.sha256, [])).rejects.toThrow(
            /couldn't fetch .*\(getaddrinfo ENOTFOUND github.com\)/,
        );
        expect(fs.existsSync(path.join(root, STATE_FILE))).toBe(false);
    });

    it('SETTINGS-93: an index install has no auto-update switch', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        await installer.installKnown('demo', entry.sha256, []);
        await expect(installer.setAutoUpdate('demo', true)).rejects.toThrow(/no update switch/);
    });

    it('SETTINGS-89: with the install record damaged nothing is offered', () => {
        const { entry } = pinOf();
        const s = setup({ known: [entry] });
        fs.writeFileSync(path.join(root, STATE_FILE), '{broken');
        expect(s.make().knownList()).toEqual([]);
    });

    it('SETTINGS-94: a plugin added by URL under a known id says so, and takes the id over', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        const installer = s.make();
        await installer.installKnown('demo', entry.sha256, []);
        s.latest({ version: '2.0.0' });
        const preview = await installer.preview(LATEST);
        expect(preview.knownAs).toBe(entry.manifest.name);
        await installer.install(LATEST, preview.sha256);
        const saved = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
        expect(saved.plugins.demo.kind).toBe('manifest');
        expect(installer.info('demo', path.join(root, 'plugins', 'demo'))?.index).toBeNull();
    });
});

describe("PluginInstaller: the player's Allow to read a game goes with the plugin (#392)", () => {
    const config = () => path.join(root, 'config');
    const allow = (pluginId: string): ConsentEntry => ({
        pluginId,
        gameId: 'demo-game',
        builds: ['aaaa'],
        listed: ['aaaa'],
        answer: 'allow',
    });
    const answered = (c: ReadingConsents) => c.now().entries.map(e => `${e.pluginId}:${e.answer}`);
    /* the daemon's own wiring (forgetWithGrants), over the real answers file */
    function world(s: ReturnType<typeof setup>) {
        fs.mkdirSync(config(), { recursive: true });
        const consents = new ReadingConsents(config(), () => {});
        const desk = new ConsentDesk({
            consents,
            blocks: new ReadingBlocks(config(), () => {}),
            plugins: () => [],
            pc: () => null,
            exePathOf: () => null,
            log: () => {},
            say: () => {},
            readable: () => {},
            unreadable: () => {},
        });
        const installer = new PluginInstaller({
            ...s.options(),
            fileGrants: new FileGrants(
                config(),
                () => {},
                forgetWithGrants({ folders: undefined, consent: desk }),
            ),
        });
        return { consents, installer };
    }
    const install = async (installer: PluginInstaller) =>
        installer.install(LATEST, (await installer.preview(LATEST)).sha256);

    it('SETTINGS-125: removing a plugin forgets its Allow, and no other plugin loses its own', async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        await install(installer);
        for (const id of ['demo', 'other']) consents.record(allow(id), false);
        await installer.remove('demo');
        expect(answered(consents)).toEqual(['other:allow']);
    });

    it('SETTINGS-125: a removed plugin forgets its Allow for every game, and a plugin whose id only begins with it keeps its own', async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        await install(installer);
        for (const pluginId of ['demo', 'demo-2']) {
            for (const gameId of ['g1', 'g2'])
                consents.record({ ...allow(pluginId), gameId }, false);
        }
        await installer.remove('demo');
        expect(answered(consents)).toEqual(['demo-2:allow', 'demo-2:allow']);
    });

    it('SETTINGS-126: a plugin added under an id starts with no Allow, whatever the file holds for the id', async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        consents.record(allow('demo'), false);
        consents.record(allow('other'), false);
        await install(installer);
        expect(answered(consents)).toEqual(['other:allow']);
    });

    it('SETTINGS-127: an update of the installed plugin keeps its Allow', async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        await install(installer);
        consents.record(allow('demo'), false);
        s.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(answered(consents)).toEqual(['demo:allow']);
    });

    it('SETTINGS-127: a plugin whose source changes, a known one now from a URL, counts as added', async () => {
        const { entry, release } = pinOf();
        const s = setup({ known: [entry] });
        s.routes.set(entry.url, release.zip);
        s.latest();
        const { consents, installer } = world(s);
        await installer.installKnown('demo', entry.sha256);
        consents.record(allow('demo'), false);
        await install(installer);
        expect(answered(consents)).toEqual([]);
    });

    it("SETTINGS-128: an answers file that can't be written or read refuses the removal and the adding, and says why", async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        await install(installer);
        consents.record(allow('demo'), false);
        fs.mkdirSync(path.join(config(), 'reading-consents.json.tmp'));
        await expect(installer.remove('demo')).rejects.toThrow(/Can't save/);
        expect(versionOn()).toBe('1.0.0');
        expect(answered(consents)).toEqual(['demo:allow']);
        fs.rmdirSync(path.join(config(), 'reading-consents.json.tmp'));
        fs.writeFileSync(path.join(config(), 'reading-consents.json'), '{');
        await expect(install(installer)).rejects.toThrow(/damaged/);
        await expect(installer.remove('demo')).rejects.toThrow(/damaged/);
        expect(versionOn()).toBe('1.0.0');
    });

    it('SETTINGS-129: a Never stays when the plugin goes, since keeping one can only refuse', async () => {
        const s = setup();
        s.latest();
        const { consents, installer } = world(s);
        await install(installer);
        consents.record({ ...allow('demo'), answer: 'never' }, false);
        await installer.remove('demo');
        expect(answered(consents)).toEqual(['demo:never']);
        await install(installer);
        expect(answered(consents)).toEqual(['demo:never']);
    });
});
