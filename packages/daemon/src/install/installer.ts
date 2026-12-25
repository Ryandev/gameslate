import path from 'node:path';
import createDebug from 'debug';
import {
    addedPermissions,
    compareVersions,
    fileGrantPermissions,
    guard,
    pluginPermissions,
    type InstalledInfo,
    type KnownPlugin,
    type PluginManifest,
    type PluginPreview,
} from '@gameslate/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import type { FileGrants } from '../plugins/file-grants.js';
import { claimProblem } from '../plugins/loader.js';
import { requirePermissionsShown, requireShown, wantsNow } from './shown-lines.js';
import {
    downloadBundle,
    downloadKnownZip,
    fetchPluginSource,
    sha256Of,
    zipManifest,
    zipMismatch,
    type FetchFn,
} from './fetch-plugin.js';
import {
    keepsAutoUpdate,
    readInstallState,
    writeInstallState,
    type InstalledPlugin,
    type InstallState,
} from './install-state.js';
import {
    loadedFrom,
    PLUGINS_SUBDIR,
    removeFolders,
    swapIn,
    swapWithKept,
    undoSwapIn,
    unpackToStaging,
} from './install-files.js';
import * as known from './known-plugins.js';
import { previewOf } from './preview.js';
import { recordYes } from './record-yes.js';
import { readZip } from './zip.js';

/*
 * Plugins the player adds by URL (docs/plugin-architecture.md, "Hosting on GitHub"). Layout under
 * the install folder (`root`):
 *   plugins/<id>/    the version in use: a plugin folder the loader reads after the presets
 *   previous/<id>/   the version before the last update, kept for a rollback
 *   staging/         a zip unpacks here, is checked, then renamed into plugins/
 *   installed.json   sources, accepted versions and permissions, pending updates (install-state.ts)
 * (the folder moves are install-files.ts). Updates: each manifest URL is re-read about hourly and
 * when the cog opens. A newer version that asks for no new permissions installs itself once none
 * of its games is running (when its auto-update switch is on); one that asks for more waits for
 * the player's confirmation of exactly that version. A version that failed to install isn't tried
 * again by itself. A new version that doesn't load is undone. Operations run one at a time.
 */

const log = createDebug('gameslate:install');

export { PLUGINS_SUBDIR } from './install-files.js';

export interface InstallerOptions {
    /** the install folder (layout above) */
    root: string;
    fetch: FetchFn;
    now: () => number;
    /** the checks the loader runs on a plugin folder: why it can't load, or null */
    inspect: (dir: string, manifest: PluginManifest) => string | null;
    /** the plugins loaded now */
    loaded: () => ReadonlyArray<{ manifest: PluginManifest; dir: string }>;
    /** whether one of these games is running */
    isRunning: (gameIds: readonly string[]) => boolean;
    /** reloads the plugin folders after a change */
    reload: () => Promise<void>;
    /** false in the tester's build: no update installs itself, only the player's Update tap
     * installs one (docs/specs/updates.md, UPDATES-17) */
    selfUpdates: boolean;
    /** the files the player let each plugin read: an update asks for those it adds, and an
     * install or update the player confirmed accepts its own (FILES-07, 10) */
    fileGrants: Pick<
        FileGrants,
        'findUnaccepted' | 'getUnaccepted' | 'acceptAll' | 'forget' | 'problem'
    >;
    /** the core's index of known plugins; tests pass their own */
    known?: readonly known.KnownEntry[];
}

/** `added`: installed from a URL whose preview the player confirmed; `confirmed`: an update
 * whose files they were shown; `by-itself`: an automatic update, which installs only when it
 * asks for nothing new. */
type HowInstalled = 'added' | 'confirmed' | 'by-itself';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class PluginInstaller {
    private state: InstallState = { plugins: {}, hidden: [] };
    /** why the saved state couldn't be read: every change is refused until it's fixed */
    readonly damaged: string | null = null;
    private queue: Promise<unknown> = Promise.resolve();
    /** the core's index of known plugins (SETTINGS-86) */
    private readonly index: readonly known.KnownEntry[];

    constructor(private readonly opts: InstallerOptions) {
        this.index = opts.known ?? known.KNOWN_PLUGINS;
        try {
            this.state = readInstallState(opts.root);
        } catch (e) {
            /* Recovered: unreadable install state is kept as 'damaged' and logged, so the
             * installer starts and says so */
            this.damaged = errorText(e);
            log('install state unreadable: %s', this.damaged);
        }
    }

    /** The folder the loader reads installed plugins from. */
    get pluginsDir(): string {
        return path.join(this.opts.root, PLUGINS_SUBDIR);
    }

    hiddenIds(): ReadonlySet<string> {
        return new Set(this.state.hidden);
    }

    private isInstalledDir(dir: string): boolean {
        return path.dirname(path.resolve(dir)) === path.resolve(this.pluginsDir);
    }

    /** What the cog shows for a loaded plugin: null for a preset (loaded from another folder). */
    info(id: string, dir: string): InstalledInfo | null {
        const entry = this.find(id);
        if (!entry || !this.isInstalledDir(dir)) return null;
        const pending = entry.pending;
        const automatic = this.installsItself(entry);
        return {
            url: entry.url,
            updates: entry.kind === 'manifest',
            autoUpdate: entry.autoUpdate,
            previous: entry.previous?.version ?? null,
            update: pending
                ? {
                      version: pending.manifest.version,
                      sha256: pending.bundle.sha256,
                      wants: wantsNow(this.opts.fileGrants, pending),
                      automatic,
                      waitingForGame: automatic && this.opts.isRunning(this.gamesOf(id, entry)),
                  }
                : null,
            checkError: entry.checkError,
            index: known.pinAhead(
                entry.kind === 'index' ? known.knownEntry(id, this.index) : undefined,
                entry,
                m => fileGrantPermissions(this.opts.fileGrants.getUnaccepted(m)),
            ),
        };
    }

    /** The index's plugins with no loaded copy and no install record (SETTINGS-89). */
    knownList(): KnownPlugin[] {
        const { plugins } = this.state;
        return this.damaged ? [] : known.listKnown(this.index, this.opts.loaded(), plugins);
    }

    /* the games of the version in use and of the pending one: either may be running */
    private gamesOf(id: string, entry: InstalledPlugin): string[] {
        const loaded = this.opts.loaded().find(p => p.manifest.id === id)?.manifest.games ?? [];
        const pending = entry.pending?.manifest.games ?? [];
        return [...loaded, ...pending].map(g => g.id);
    }

    /** What `url` holds, for the player to confirm. Nothing is installed. */
    preview(url: string): Promise<PluginPreview> {
        return this.serial(async () => {
            const fetched = await fetchPluginSource(this.opts.fetch, url);
            const { id } = fetched.manifest;
            const here = this.opts.loaded().find(p => p.manifest.id === id);
            const replaces = here
                ? { version: here.manifest.version, preset: this.info(id, here.dir) === null }
                : null;
            return previewOf(fetched, replaces, known.knownEntry(id, this.index)?.manifest.name);
        });
    }

    /** Installs what `url` holds, provided its zip is still the one the player confirmed. */
    install(url: string, sha256: string): Promise<void> {
        return this.serial(async () => {
            const fetched = await fetchPluginSource(this.opts.fetch, url);
            const confirmed = fetched.kind === 'manifest' ? fetched.bundle.sha256 : fetched.sha256;
            guard(
                confirmed === sha256,
                'the plugin changed since you looked at it: look it up again',
            );
            const zip =
                fetched.kind === 'manifest'
                    ? await downloadBundle(this.opts.fetch, fetched.bundle)
                    : fetched.zip;
            const previous = this.find(fetched.manifest.id);
            await this.activate(
                zip,
                fetched.kind === 'manifest' ? fetched.manifest : null,
                { url: fetched.url, kind: fetched.kind, autoUpdate: keepsAutoUpdate(previous) },
                'added',
            );
        });
    }

    /** Installs a known plugin of the core's index, or its newer pin over an index install: the
     * zip at the index's URL and nothing else is fetched, and only when its sha256 is the one the
     * player was shown (SETTINGS-89 to 93, 95). A call without the lines shown counts as showing
     * none: a first install needs none, a newer pin over a held one that adds any is refused. */
    installKnown(id: string, sha256: string, shown: readonly string[] = []): Promise<void> {
        return this.serial(async () => {
            const held = this.find(id);
            const pin = known.knownToInstall(this.index, { id, sha256 }, held, this.opts.loaded());
            /* a newer pin takes the permissions it adds and the file lines the record doesn't
             * hold yet: only those shown (SETTINGS-122); a first install shows them all, from the
             * index */
            if (held) {
                requireShown(this.opts.fileGrants, pin.manifest, { id, shown, held });
            }
            const zip = await downloadKnownZip(this.opts.fetch, pin);
            await this.activate(
                zip,
                pin.manifest,
                { url: pin.url, kind: 'index', autoUpdate: false },
                held ? 'confirmed' : 'added',
            );
        });
    }

    /** Installs the pending update the player saw (its zip's sha256): refused if another
     * version has been found since, whose permissions they haven't seen. */
    update(id: string, sha256: string, shown: readonly string[]): Promise<void> {
        return this.serial(async () => {
            guard(
                this.entry(id).pending?.bundle.sha256 === sha256,
                `${id}'s update changed since you looked at it: look again`,
            );
            await this.applyPending(id, 'confirmed', shown);
        });
    }

    /** Swaps the version in use with the one kept for a rollback. */
    rollback(id: string): Promise<void> {
        return this.serial(async () => {
            const entry = this.entry(id);
            guard(entry.previous, `${id} has no earlier version kept`);
            swapWithKept(this.opts.root, id);
            const { version, sha256, permissions } = entry;
            this.save(id, {
                ...entry,
                ...entry.previous,
                previous: { version, sha256, permissions },
                skipVersion: version,
                pending: null,
            });
            log('%s rolled back from %s to %s', id, version, entry.previous.version);
            await this.opts.reload();
        });
    }

    /** Deletes an installed plugin and the version kept for it, and forgets the files the
     * player let it read (FILES-22): first, so a record that can't be written changes nothing. */
    remove(id: string): Promise<void> {
        return this.serial(async () => {
            this.entry(id);
            this.opts.fileGrants.forget(id);
            removeFolders(this.opts.root, id);
            const { [id]: _removed, ...rest } = this.state.plugins;
            this.write({ ...this.state, plugins: rest });
            await this.opts.reload();
        });
    }

    /** Hides a loaded preset (it isn't loaded any more) or shows a hidden one again. */
    setHidden(id: string, hidden: boolean): Promise<void> {
        return this.serial(async () => {
            const preset = this.opts
                .loaded()
                .some(p => p.manifest.id === id && !this.isInstalledDir(p.dir));
            guard(!hidden || preset, `${id} isn't a built-in plugin in use`);
            guard(hidden || this.state.hidden.includes(id), `${id} isn't hidden`);
            guard(hidden || !this.find(id), `remove the installed copy of ${id} first`);
            const others = this.state.hidden.filter(h => h !== id);
            this.write({ ...this.state, hidden: hidden ? [...others, id] : others });
            await this.opts.reload();
        });
    }

    setAutoUpdate(id: string, on: boolean): Promise<void> {
        return this.serial(async () => {
            guard(this.entry(id).kind === 'manifest', `${id} has no update switch`);
            this.save(id, { ...this.entry(id), autoUpdate: on });
            if (on) await this.applyWaiting();
        });
    }

    /** Re-reads every manifest URL, then installs the updates that may install themselves. */
    checkForUpdates(): Promise<void> {
        return this.serial(async () => {
            for (const [id, entry] of Object.entries(this.state.plugins)) {
                if (entry.kind === 'manifest') await this.check(id, entry);
            }
            await this.applyWaiting();
        });
    }

    /** Installs the pending updates that may install themselves and whose games aren't running. */
    applyWaitingUpdates(): Promise<void> {
        return this.serial(() => this.applyWaiting());
    }

    private async applyWaiting(): Promise<void> {
        for (const [id, entry] of Object.entries(this.state.plugins)) {
            if (!entry.pending || !this.installsItself(entry)) continue;
            if (this.opts.isRunning(this.gamesOf(id, entry))) continue;
            const failedSha256 = entry.pending.bundle.sha256;
            await this.applyPending(id, 'by-itself').catch((e: unknown) => {
                /* shown in the cog; not retried by itself until another version is published */
                this.save(id, {
                    ...this.entry(id),
                    failedSha256,
                    checkError: `the update failed: ${errorText(e)}`,
                });
            });
        }
    }

    private installsItself(entry: InstalledPlugin): boolean {
        const pending = entry.pending;
        return (
            this.opts.selfUpdates &&
            entry.autoUpdate &&
            pending !== null &&
            wantsNow(this.opts.fileGrants, pending).length === 0 &&
            pending.manifest.version !== entry.skipVersion &&
            pending.bundle.sha256 !== entry.failedSha256
        );
    }

    private async check(id: string, entry: InstalledPlugin): Promise<void> {
        try {
            const fetched = await fetchPluginSource(this.opts.fetch, entry.url);
            guard(fetched.kind === 'manifest', `${entry.url} now serves a zip`);
            const { manifest } = fetched;
            guard(manifest.id === id, `${entry.url} now serves ${manifest.id}`);
            const newer = compareVersions(manifest.version, entry.version) > 0;
            const wants = [
                ...addedPermissions(
                    entry.permissions,
                    pluginPermissions(manifest, PERMISSION_CONTEXT),
                ),
                ...fileGrantPermissions(this.opts.fileGrants.getUnaccepted(manifest)),
            ];
            const failed = entry.failedSha256 === fetched.bundle.sha256;
            this.save(id, {
                ...entry,
                pending: newer ? { manifest, bundle: fetched.bundle, wants } : null,
                checkError: failed ? entry.checkError : null,
            });
        } catch (e) {
            /* Recovered: a failed update check is logged and saved as that plugin's checkError,
             * so the player sees it */
            log('update check for %s failed: %s', id, errorText(e));
            this.save(id, { ...entry, checkError: errorText(e) });
        }
    }

    private async applyPending(
        id: string,
        how: HowInstalled,
        cardShowed: readonly string[] | null = null,
    ): Promise<void> {
        const entry = this.entry(id);
        const pending = entry.pending;
        guard(pending, `${id} has no update waiting`);
        /* the yes covers only the permissions the card showed (SETTINGS-122) */
        if (cardShowed) {
            requirePermissionsShown(id, cardShowed, entry.permissions, pending.manifest);
        }
        /* the yes covers only the file lines shown: a pending found before they were listed (an
         * older core's), or a record changed since, shows them again first (FILES-08, 13) */
        /* the lines the player's card showed (SETTINGS-122), else the ones found with the update */
        const shown = new Set(cardShowed ?? pending.wants.map(w => w.key));
        /* one installing itself records nothing, so it needs no lines shown */
        const unshown =
            how === 'confirmed'
                ? fileGrantPermissions(this.opts.fileGrants.getUnaccepted(pending.manifest))
                : [];
        if (unshown.some(w => !shown.has(w.key))) {
            const found = new Set(pending.wants.map(w => w.key));
            this.save(id, {
                ...entry,
                pending: {
                    ...pending,
                    wants: [...pending.wants, ...unshown.filter(w => !found.has(w.key))],
                },
            });
            throw new Error(`${id}'s update changed since you looked at it: look again`);
        }
        const zip = await downloadBundle(this.opts.fetch, pending.bundle);
        await this.activate(zip, pending.manifest, entry, how);
    }

    /** Checks a zip and makes it the version in use, keeping the one it replaces; undone when
     * the reloaded core doesn't load it. */
    private async activate(
        zip: Buffer,
        published: PluginManifest | null,
        source: Pick<InstalledPlugin, 'url' | 'kind' | 'autoUpdate'>,
        how: HowInstalled,
    ): Promise<void> {
        /* a yes the record can't take is refused before anything changes (FILES-07) */
        const recordProblem = how === 'by-itself' ? null : this.opts.fileGrants.problem();
        guard(!recordProblem, () => `${recordProblem}`);
        const files = readZip(zip);
        const manifest = zipManifest(files);
        const mismatch = published ? zipMismatch(published, manifest) : null;
        guard(!mismatch, () => `${mismatch}`);
        const others = this.opts.loaded().filter(p => p.manifest.id !== manifest.id);
        const claimed = claimProblem(manifest, others);
        guard(!claimed, () => `${claimed}`);
        /* an earlier yes under this id never covers the plugin added now, not even when its own
         * yes fails to save after the swap below: its builds then wait for a Review (FILES-22) */
        if (how === 'added') this.opts.fileGrants.forget(manifest.id);
        const staged = unpackToStaging(this.opts.root, files, manifest.id);
        const before = this.state;
        const was = this.find(manifest.id);
        let kept: boolean;
        try {
            const problem = this.opts.inspect(staged.dir, manifest);
            guard(!problem, `${manifest.id} ${manifest.version} can't load: ${problem}`);
            kept = swapIn(this.opts.root, staged.dir, manifest.id, was !== undefined);
        } finally {
            staged.cleanup();
        }
        this.save(manifest.id, {
            ...source,
            version: manifest.version,
            sha256: sha256Of(zip),
            permissions: pluginPermissions(manifest, PERMISSION_CONTEXT),
            installedAt: this.opts.now(),
            /* a version from another URL is kept only to undo a failed load, never to roll
             * back to: it would run under this one's URL and file lines (FILES-22) */
            previous:
                kept && was && was.url === source.url
                    ? { version: was.version, sha256: was.sha256, permissions: was.permissions }
                    : null,
            skipVersion: null,
            failedSha256: null,
            pending: null,
            checkError: null,
        });
        await this.opts.reload();
        if (loadedFrom(this.opts.loaded(), this.opts.root, manifest)) {
            /* the player confirmed this zip, its file lines shown (FILES-10); one installing itself
             * asked for nothing new */
            log('installed %s %s from %s', manifest.id, manifest.version, source.url);
            if (how !== 'by-itself') recordYes(this.opts.fileGrants, manifest);
            return;
        }
        undoSwapIn(this.opts.root, manifest.id, kept);
        this.write(before);
        await this.opts.reload();
        throw new Error(
            `${manifest.id} ${manifest.version} didn't load (the daemon's log says why)`,
        );
    }

    /* own keys only: an id like `constructor` must not find Object.prototype's */
    private find(id: string): InstalledPlugin | undefined {
        return Object.hasOwn(this.state.plugins, id) ? this.state.plugins[id] : undefined;
    }

    private entry(id: string): InstalledPlugin {
        const entry = this.find(id);
        guard(entry, `${id} wasn't added by URL`);
        return entry;
    }

    private save(id: string, entry: InstalledPlugin): void {
        this.write({ ...this.state, plugins: { ...this.state.plugins, [id]: entry } });
    }

    private write(state: InstallState): void {
        writeInstallState(this.opts.root, state);
        this.state = state;
    }

    /** Runs `op` after every earlier one; refuses all of them while the saved state is damaged. */
    private serial<T>(op: () => Promise<T>): Promise<T> {
        const damaged = this.damaged;
        const run = this.queue.then(() => {
            guard(!damaged, `plugin installs are off: ${damaged}`);
            return op();
        });
        this.queue = run.catch(() => undefined);
        return run;
    }
}
