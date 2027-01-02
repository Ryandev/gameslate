import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { guard, type PluginManifest } from '@mabelguide/sdk';
import { ReadingConsents } from '../attach/reading-consents.js';
import { FileGrants } from '../plugins/file-grants.js';
import { buildAllowHooks } from '../install/build-allow-hooks.js';
import { hiddenPresets } from '../install/install-files.js';
import { PluginInstaller } from '../install/installer.js';
import type { KnownEntry } from '../install/known-plugins.js';
import {
    fakeFetch,
    makeRelease,
    serve,
    type FakeRoute,
    type ReleaseOptions,
} from './plugin-release.js';

/*
 * What the installer's tests share: a throwaway install folder (`root`, a live binding: read it
 * inside a test, never at the top of a file) and an installer over a fake network.
 */

export const BASE = 'https://github.com/o/mabel-demo/releases';
export const LATEST = `${BASE}/latest/download/manifest.json`;

export let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** An empty install folder in place of the one in use (a test that starts over). */
export function freshRoot(): void {
    fs.rmSync(root, { recursive: true, force: true });
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-'));
}

/* the plugins a folder holds, but for a version the loader refuses */
function pluginsIn(folder: string, refuse: string | undefined) {
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).flatMap(name => {
        const read = readPluginManifest(path.join(folder, name));
        return 'manifest' in read && read.manifest.version !== refuse
            ? [{ manifest: read.manifest, dir: path.join(folder, name) }]
            : [];
    });
}

/* The player's records an install reads and changes: the files the plugins may read, and the Allows to
 * read a game, kept or forgotten by an install through the daemon's own `buildAllowHooks` (SETTINGS-906). Tests read the
 * Allows through their own `ReadingConsents` on `<root>/config`. */
function recordsIn(base: string) {
    const config = path.join(base, 'config');
    return {
        fileGrants: new FileGrants(config, () => {}),
        ...buildAllowHooks({
            checkAllowsWritable: () => new ReadingConsents(config, () => {}).checkWritable(),
            keepBuildAllows: (id, kept) => {
                const why = new ReadingConsents(config, () => {}).keepBuildAllows(id, kept);
                guard(why === 'forgot' || why === 'had-none', 'the Allows were not forgotten');
            },
        }),
    };
}

/* a release served at its own tag, and named by the latest-download URL */
function publishLatest(routes: Map<string, FakeRoute>, options: ReleaseOptions) {
    const release = makeRelease(options);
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
}

/* An installer over a fake network; `latest` publishes a release at the latest-download URL.
 * Reloading reads the installed folders back, as the daemon's loader would. */
export function setup(
    opts: {
        inspect?: (dir: string, manifest: PluginManifest) => string | null | Promise<string | null>;
        /** why this PC can't take a manifest (not a fault of the zip) */
        pcProblem?: (manifest: PluginManifest) => string | null;
        others?: PluginManifest[];
        /** a version the loader refuses (as for a broken after-assets module) */
        refuse?: string;
        /** the core's index of known plugins (SETTINGS-86) */
        known?: KnownEntry[];
        /** the installer's clock: a time of day, fixed at 1000 unless a test steps it */
        now?: () => number;
        /** a real layout: the folders `daemonPaths` gives, the kept folder read first, a hidden preset not loaded */
        paths?: { installedRoot: string; keptPluginsDir: string };
        /** the plugin whose open on the thread failed in the last reload (PLUGINLOAD-46) */
        openFailed?: (id: string) => boolean;
        /** runs as each reload starts (the player acts while an install loads) */
        beforeReload?: () => void;
    } = {},
) {
    const base = opts.paths?.installedRoot ?? root;
    let current: PluginInstaller | undefined;
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    let loaded: Array<{ manifest: PluginManifest; dir: string }> = [];
    /* `withdrawn` is the installer's own question to the loader (PLUGINS-99): a test sets it, so a reload
     * leaves out what the real loader would; `refuse` is a version the loader can't load, set late */
    const world: {
        running: string[];
        reloads: number;
        withdrawn: ((found: { manifest: PluginManifest; dir: string }) => boolean) | null;
        refuse: string | undefined;
    } = { running: [], reloads: 0, withdrawn: null, refuse: undefined };
    const pluginsDir = path.join(base, 'plugins');
    const foldersRead = opts.paths ? [opts.paths.keptPluginsDir, pluginsDir] : [pluginsDir];
    const reloadNow = () => {
        world.reloads++;
        const hidden = hiddenPresets(base, current?.hiddenIds() ?? new Set());
        const found = foldersRead
            .flatMap(folder => pluginsIn(folder, world.refuse ?? opts.refuse))
            .filter(p => !(world.withdrawn?.(p) ?? false));
        const byId = new Map(found.filter(p => !hidden(p)).map(p => [p.manifest.id, p]));
        loaded = [
            ...(opts.others ?? []).map(m => ({ manifest: m, dir: '/presets/x' })),
            ...byId.values(),
        ];
    };
    reloadNow();
    const options = (): ConstructorParameters<typeof PluginInstaller>[0] => ({
        root: base,
        ...(opts.paths ? { keptDir: opts.paths.keptPluginsDir } : {}),
        fetch: net.fetch,
        now: opts.now ?? (() => 1000),
        inspect: (dir, manifest) => opts.inspect?.(dir, manifest) ?? null,
        pcProblem: manifest => opts.pcProblem?.(manifest) ?? null,
        loaded: () => loaded,
        openFailed: id => opts.openFailed?.(id) ?? false,
        isRunning: games => games.some(g => world.running.includes(g)),
        reload: () => Promise.resolve().then(opts.beforeReload).then(reloadNow),
        ...recordsIn(base),
        ...(opts.known ? { known: opts.known } : {}),
    });
    const make = () => (current = new PluginInstaller(options()));
    const latest = (release: ReleaseOptions = {}) => publishLatest(routes, release);
    return {
        routes,
        net,
        world,
        make,
        options,
        latest,
        reloadNow,
        installed: () => loaded.filter(p => p.dir.startsWith(base)),
    };
}

export const versionIn = (dir: string) => {
    const read = readPluginManifest(dir);
    return 'manifest' in read ? read.manifest.version : null;
};

export const versionOn = (id = 'demo') => {
    const read = readPluginManifest(path.join(root, 'plugins', id));
    guard('manifest' in read, () => `no readable plugin ${id}`);
    return read.manifest.version;
};

export async function installLatest(s: ReturnType<typeof setup>, o: ReleaseOptions = {}) {
    /* the release it serves isn't needed here */
    void s.latest(o);
    const installer = s.make();
    const preview = await installer.preview(LATEST);
    await installer.install(LATEST, preview.shown);
    return installer;
}
