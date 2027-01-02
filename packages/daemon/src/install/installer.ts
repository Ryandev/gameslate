import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import {
    compareVersions,
    FILE_GRANT_KEY_PREFIX,
    fileGrantPermissions,
    fileLineKey,
    guard,
    pluginFileGrants,
    pluginPermissions,
    type FileGrant,
    type InstalledInfo,
    type KnownPlugin,
    type PluginManifest,
    type PluginPermission,
    type PluginPreview,
} from '@mabelguide/sdk';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { keptBuilds } from './kept-builds.js';
import { currentWants } from './pending-wants.js';
import {
    downloadBundle,
    downloadKnownZip,
    fetchPluginSource,
    githubHost,
    hostsOfLink,
    sha256Of,
    type Fetched,
} from './fetch-plugin.js';
import { checkedZip } from './install-checks.js';
import type { InstallerOptions } from './install-options.js';
import { chargeRejection, RejectedVersion } from './install-rejected.js';
import { settleInstall } from './install-recovery.js';
import { swapAndLoad, type SwapDeps } from './install-swap.js';
import {
    keepsAutoUpdate,
    NOTHING_INSTALLED,
    readInstallState,
    writeInstallState,
    type InstalledPlugin,
    type InstallState,
} from './install-state.js';
import { PLUGINS_SUBDIR, removeFolders, unpackToStaging } from './install-files.js';
import * as known from './known-plugins.js';
import { previewOf } from './preview.js';
import {
    oursAsFetched,
    resolveAddress,
    type AddressPreview,
    type ResolvedAddress,
} from './address.js';
import { shownOnAdd, shownOnUpdate } from './shown.js';
import { UPDATES_WITH_MABEL } from './held-with-mabel.js';
import { checkedEntry, pinnedEntry, type CheckFailureKind } from './update-check.js';
import {
    clearInstalledByPlayer,
    markInstalledByPlayer,
    wasInstalledByPlayer,
} from './player-installs.js';
import { recordYes } from './record-yes.js';
import { withHidden, withoutWanted, withRemoved } from './wanted-choice.js';
import { wantedHostFor } from './wanted-host.js';
import { WITHDRAWN_NOTICE, withdrawnLoad } from './withdrawn.js';
import { adoptChoice, tryWanted, type WantedHost, type WantedOutcome } from './wanted-install.js';

/*
 * Plugins the player adds by URL (docs/plugin-architecture.md, "Hosting on GitHub"). Layout under
 * the install folder (`root`):
 *   plugins/<id>/    the version in use: a plugin folder the loader reads after the presets
 *   working/<id>/    the version in use, waiting while its replacement loads (PLUGINS-09)
 *   staging/         a zip unpacks here, is checked, then renamed into plugins/
 *   installed.json   sources, accepted versions and permissions, pending updates, and the mark of
 *                    a load in progress (install-state.ts; a start or an operation that
 *                    finds it settles it: install-recovery.ts)
 * (the folder moves are install-files.ts). Updates: each manifest is re-read once a day (update-timers.ts)
 * and when the cog opens: a plugin added by URL at its URL, an index plugin at the link the core
 * makes from the index (PLUGINS-97). A newer version that asks for no new permissions installs itself once none
 * of its games is running (when its auto-update switch is on); one that asks for more waits for
 * the player's confirmation of exactly that version. A new version that fails its checks or
 * doesn't load is dropped and the working one kept, with no way back to an older one; its zip isn't
 * tried again by itself. Operations run one at a time.
 */

const log = createDebug('mabel:install');

export { PLUGINS_SUBDIR } from './install-files.js';
export type { InstallerOptions } from './install-options.js';

/* how a zip is installed, and for 'confirmed' the file lines its yes covers (FILES-48) */
type HowAndLines = { how: HowInstalled; lines?: readonly FileGrant[] };

/* whether two waiting updates name the same zip asking for the same lines (FILES-48) */
function samePending(a: InstalledPlugin['pending'], b: InstalledPlugin['pending']): boolean {
    const keys = (p: InstalledPlugin['pending']) => p?.wants.map(w => w.key).join('\n');
    return a?.bundle.sha256 === b?.bundle.sha256 && keys(a) === keys(b);
}

/** `added`: installed from a URL whose preview the player confirmed; `confirmed`: an update
 * whose files they were shown; `by-itself`: an automatic update, which installs only when it
 * asks for nothing new; `first-start`: the installer's choice, which the player has not been shown
 * file by file, so it records no file line (PLUGINS-06, 63). */
type HowInstalled = 'added' | 'confirmed' | 'by-itself' | 'first-start';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class PluginInstaller {
    private state: InstallState = NOTHING_INSTALLED;
    /** why the saved state couldn't be read: every change is refused until it's fixed */
    readonly damaged: string | null = null;
    private queue: Promise<unknown> = Promise.resolve();
    /** an earlier run's mark: the record's, as this installer started (PLUGINS-41) */
    private startMark: InstallState['loading'] = null;
    /** plugins whose automatic update failed since the last check: not tried again until the next */
    private readonly retryAfterCheck = new Set<string>();
    /** the core's index of known plugins (SETTINGS-86) */
    private readonly index: readonly known.KnownEntry[];

    constructor(private readonly opts: InstallerOptions) {
        this.index = opts.known ?? known.KNOWN_PLUGINS;
        try {
            this.state = readInstallState(opts.root);
            this.startMark = this.state.loading;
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

    /* a copy in the data folder's `plugins`, which a Linux update keeps (PLUGINS-92) */
    private isKeptDir(dir: string): boolean {
        const { keptDir } = this.opts;
        return keptDir !== undefined && path.dirname(path.resolve(dir)) === path.resolve(keptDir);
    }

    /* a plain zip has no manifest to look at, and an index plugin the index dropped has no link to make;
     * a manifest plugin and one of the core's index are both looked at (checkForUpdates) */
    private isChecked(id: string, entry: { kind: 'manifest' | 'zip' | 'index' }): boolean {
        if (entry.kind === 'zip') return false;
        return entry.kind === 'manifest' || known.knownEntry(id, this.index) !== undefined;
    }

    private fromIndex(entry: { kind: 'manifest' | 'zip' | 'index' }): { fromIndex?: true } {
        if (entry.kind === 'index') return { fromIndex: true };
        return {};
    }

    /** What the cog shows for a loaded plugin: null for a preset (loaded from another folder). */
    info(id: string, dir: string): InstalledInfo | null {
        const entry = this.find(id);
        if (!this.isInstalledDir(dir))
            return !entry && this.isKeptDir(dir) ? this.keptInfo(id, dir) : null;
        if (!entry) return this.keptInfo(id, dir);
        const pending = entry.pending;
        /* with the switch off it installs nothing by itself (PLUGINS-110), so the card says nothing of it (SETTINGS-908) */
        const automatic = this.installsItself(entry) && this.updatesAllowed();
        return {
            url: entry.url,
            updates: this.isChecked(id, entry),
            autoUpdate: entry.autoUpdate,
            update: pending
                ? {
                      version: pending.manifest.version,
                      sha256: pending.bundle.sha256,
                      shown: shownOnUpdate(entry, pending),
                      wants: this.wantsNow(pending),
                      automatic,
                      waitingForGame: automatic && this.opts.isRunning(this.gamesOf(id, entry)),
                  }
                : null,
            checkError: entry.checkError,
            ...this.fromIndex(entry),
            ...(this.heldAtPin(id, entry) ? { updatesWithMabel: UPDATES_WITH_MABEL } : {}),
            index: known.pinAhead(
                entry.kind === 'index' ? known.knownEntry(id, this.index) : undefined,
                entry,
                m => this.fileWantsOf(m),
            ),
        };
    }

    /** The loaded copy under `<root>/plugins` or the data folder's `plugins` that has no install
     * record: what a Linux update keeps from a tarball that held plugins (PLUGINS-72, 87, 92). */
    private kept(id: string): PluginManifest | undefined {
        if (this.find(id)) return undefined;
        return this.opts
            .loaded()
            .find(
                p => p.manifest.id === id && (this.isInstalledDir(p.dir) || this.isKeptDir(p.dir)),
            )?.manifest;
    }

    /* a copy in the data folder, which the daemon can't delete: Remove hides it (PLUGINS-92, 67) */
    private keepsCopyOf(id: string): boolean {
        const { keptDir } = this.opts;
        return keptDir !== undefined && fs.existsSync(path.join(keptDir, id));
    }

    /* a kept copy: nothing to update from, the core's newer pin over it (PLUGINS-92) */
    private keptInfo(id: string, dir: string): InstalledInfo | null {
        const manifest = this.opts
            .loaded()
            .find(p => p.dir === dir && p.manifest.id === id)?.manifest;
        if (!manifest) return null;
        return {
            url: '',
            updates: false,
            autoUpdate: false,
            update: null,
            checkError: null,
            index: known.pinAhead(
                known.knownEntry(id, this.index),
                {
                    version: manifest.version,
                    permissions: pluginPermissions(manifest, PERMISSION_CONTEXT),
                },
                m => this.fileWantsOf(m, manifest),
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

    /** What `address` holds, for the player to confirm. Nothing is installed. */
    async preview(address: string): Promise<PluginPreview & { shown: string }> {
        const { preview, shown } = await this.previewAddress(address);
        return { ...preview, shown };
    }

    /** `preview`, with what Mabel will fetch and, when the plugin's id is already installed from
     * another address, that address (PLUGINS-104). The address is turned into a link before any
     * request; one of ours is shown from the index and fetches nothing. */
    async previewAddress(address: string): Promise<AddressPreview> {
        const at = resolveAddress(address, this.index);
        return this.serial(async () => (await this.lookAt(at)).answer);
    }

    /* what is at the address now, and all a card says of it; Add draws it and Install compares it */
    private async lookAt(
        at: ResolvedAddress,
    ): Promise<{ fetched: Fetched; answer: AddressPreview }> {
        const fetched = at.ours
            ? oursAsFetched(at.ours)
            : await fetchPluginSource(this.opts.fetch, at.url, hostsOfLink(at.url));
        const { id } = fetched.manifest;
        const here = this.opts.loaded().find(p => p.manifest.id === id);
        const replaces = here
            ? { version: here.manifest.version, preset: this.info(id, here.dir) === null }
            : null;
        const knownAs = known.knownEntry(id, this.index)?.manifest.name;
        const drawn = {
            preview: previewOf(fetched, replaces, knownAs),
            fetches: {
                url: at.url,
                host: at.host,
                replacesUrl: this.addressOf(id, at.url),
                replacesNoAddress: this.noAddressOf(id, replaces),
            },
        };
        return { fetched, answer: { ...drawn, shown: shownOnAdd(fetched, drawn) } };
    }

    /* why the copy in use has no address to name, or null when it has one or there is none */
    private noAddressOf(
        id: string,
        replaces: PluginPreview['replaces'],
    ): AddressPreview['fetches']['replacesNoAddress'] {
        if (replaces === null || this.find(id)) return null;
        return replaces.preset ? 'built-in' : 'unknown';
    }

    /* the address an installed plugin is checked at, when it isn't `newUrl`: an index install's is
     * the one the core makes from the index, never a stored one */
    private addressOf(id: string, newUrl: string): string | null {
        const held = this.find(id);
        if (!held) return null;
        const entry = known.knownEntry(id, this.index);
        const old = held.kind === 'index' && entry ? known.latestManifestUrl(entry.repo) : held.url;
        return old === newUrl ? null : old;
    }

    /** Installs what `address` holds, provided all of it is still what the card showed (`shown`,
     * PLUGINS-112; a page that sends none is refused). One of ours installs the index's plugin at
     * the index's pin, never what a link serves. */
    async install(address: string, shown: string | undefined): Promise<void> {
        const at = resolveAddress(address, this.index);
        return this.serial(async () => {
            const { fetched, answer } = await this.lookAt(at);
            guard(
                answer.shown === shown,
                'the plugin changed since you looked at it: look it up again',
            );
            if (at.ours) return this.installPin(at.ours.id, at.ours.sha256);
            const zip =
                fetched.kind === 'manifest'
                    ? await downloadBundle(this.opts.fetch, fetched.bundle, hostsOfLink(at.url))
                    : fetched.zip;
            const previous = this.find(fetched.manifest.id);
            await this.activate(
                zip,
                fetched.kind === 'manifest' ? fetched.manifest : null,
                { url: fetched.url, kind: fetched.kind, autoUpdate: keepsAutoUpdate(previous) },
                { how: 'added' },
            );
        });
    }

    /** Installs a known plugin of the core's index, or its newer pin over an index install: the
     * zip at the index's URL and nothing else is fetched, and only when its sha256 is the one the
     * player was shown (SETTINGS-89 to 93, 95). */
    installKnown(id: string, sha256: string, fileKeys?: readonly string[]): Promise<void> {
        return this.serial(() => this.installPin(id, sha256, fileKeys));
    }

    private async installPin(id: string, sha256: string, fileKeys?: readonly string[]) {
        const kept = this.kept(id);
        const held = this.find(id) ?? (kept && { kind: 'index', version: kept.version });
        const pin = known.knownToInstall(this.index, { id, sha256 }, held, this.opts.loaded());
        /* an update's yes covers the lines its card listed; a first install's preview lists
         * them all (FILES-48) */
        const lines = held ? this.linesShown(pin.manifest, fileKeys) : undefined;
        guard(!held || lines, () => `${id}'s update changed since you looked at it: look again`);
        const zip = await downloadKnownZip(this.opts.fetch, pin);
        await this.activate(
            zip,
            pin.manifest,
            { url: pin.url, kind: 'index', autoUpdate: false },
            { how: held ? 'confirmed' : 'added', lines: lines ?? undefined },
        );
    }

    /** Why the installer's choice can't be read, or null (PLUGINS-61): shown at Settings → Plugins. */
    choiceProblem: string | null = null;

    /** Each plugin the installer's choice still has to install, and why not yet (PLUGINS-26). */
    wanted(): InstallState['wanted'] {
        return this.state.wanted;
    }

    /** Reads the installer's choice (PLUGINS-61, 62; wanted-install.ts). */
    adoptChoice(file: string): Promise<void> {
        return this.serial(() => {
            this.choiceProblem = adoptChoice(this.wantedHost(), file);
            return Promise.resolve();
        });
    }

    /** Tries one wanted plugin: its pinned zip, installed as a first start (PLUGINS-63, 64). */
    installWanted(id: string, again = false): Promise<WantedOutcome> {
        return this.serial(() => tryWanted(this.wantedHost(), id, again));
    }

    private wantedHost(): WantedHost {
        return wantedHostFor({
            state: () => this.state,
            write: state => this.write(state),
            index: this.index,
            opts: this.opts,
            hasRecorded: id => this.find(id) !== undefined,
            activate: (zip, manifest, source) =>
                this.activate(zip, manifest, source, { how: 'first-start' }),
        });
    }

    /** Installs the pending update the player saw (`shown`, PLUGINS-112) and records as allowed the
     * file lines the card listed (`fileKeys`), no other: refused if another version has been found
     * since, whose permissions they haven't seen, or if the update now asks for a line not among
     * them (FILES-48). */
    update(id: string, shown: string | undefined, fileKeys?: readonly string[]): Promise<void> {
        return this.serial(async () => {
            const entry = this.entry(id);
            guard(
                entry.pending !== null && shownOnUpdate(entry, entry.pending) === shown,
                `${id}'s update changed since you looked at it: look again`,
            );
            await this.applyPending(id, 'confirmed', fileKeys);
        });
    }

    /** Deletes an installed plugin, and forgets the files the
     * player let it read (FILES-22): first, so a record that can't be written changes nothing. */
    remove(id: string): Promise<void> {
        return this.serial(async () => {
            if (this.find(id) === undefined && Object.hasOwn(this.state.wanted, id)) {
                /* chosen but never installed: nothing to delete, it only stops being wanted */
                this.write(withRemoved(withoutWanted(this.state, id), id, true));
                return;
            }
            if (!this.kept(id)) guard(this.find(id), `${id} wasn't added by URL`);
            this.opts.fileGrants.forget(id);
            removeFolders(this.opts.root, id);
            clearInstalledByPlayer(this.opts.root, id);
            const { [id]: _removed, ...rest } = this.state.plugins;
            const removed = withRemoved(withoutWanted(this.state, id), id, true);
            /* a copy kept in the data folder would load again once the installs folder's is gone */
            this.write({
                ...(this.keepsCopyOf(id) ? withHidden(removed, id, true) : removed),
                plugins: rest,
            });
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
            this.write(withHidden(this.state, id, hidden));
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

    /** Re-reads every manifest: a plugin added by link at its link, an index plugin at the link
     * the core makes from the index (PLUGINS-97); then installs the updates that may install
     * themselves. Says how many plugins it asked about and how the first failure failed. */
    checkForUpdates(): Promise<{ checked: number; failure: CheckFailureKind | null }> {
        return this.serial(async () => {
            await this.replaceAllWithdrawn();
            this.retryAfterCheck.clear();
            let checked = 0;
            let failure: CheckFailureKind | null = null;
            for (const [id, entry] of Object.entries(this.state.plugins)) {
                const index = entry.kind === 'index' ? known.knownEntry(id, this.index) : undefined;
                /* a zip added by its address has no manifest; an index plugin the index has
                 * dropped has no link to make */
                if (entry.kind === 'zip' || (entry.kind === 'index' && !index)) continue;
                /* kept at this Mabel's pin: nothing is asked at its link (PLUGINS-102) */
                if (this.heldAtPin(id, entry)) continue;
                const firstLook = wasInstalledByPlayer(this.opts.root, id);
                const result = await checkedEntry(this.opts, id, entry, {
                    index,
                    takeAtOnce: firstLook,
                    withdrawnBy: known.knownEntry(id, this.index),
                    installed: this.installedManifest(id),
                });
                this.save(id, this.withOwnPin(id, result.entry, index));
                /* a check that read the manifest is the first look; one that failed leaves it for the next */
                if (firstLook && result.failure === null)
                    clearInstalledByPlayer(this.opts.root, id);
                checked++;
                failure ??= result.failure;
            }
            await this.applyWaiting();
            return { checked, failure };
        });
    }

    /** The loader's question (PLUGINS-99): whether a found plugin is a version or a zip the index
     * takes back, so it isn't loaded. Read from the record as it is now. */
    isWithdrawn = (found: { manifest: { id: string; version: string }; dir: string }): boolean =>
        withdrawnLoad(this.state, this.opts.root, this.index)(found);

    /** Replaces each installed copy the index takes back by the index's pin, even a lower version
     * (PLUGINS-99): the pin's zip by its hash, on GitHub's hosts, as an index install. A pin that
     * can't be fetched leaves the plugin not loaded, saying so in the core's words; a pin that asks
     * for more than was accepted waits for the player, who sees it as a newer pin of the index. */
    replaceWithdrawn(): Promise<void> {
        return this.serial(() => this.replaceAllWithdrawn());
    }

    private async replaceAllWithdrawn(): Promise<void> {
        for (const [id, entry] of Object.entries(this.state.plugins)) {
            const pin = known.knownEntry(id, this.index);
            if (!pin || !known.takenBackFor(entry.kind, pin, entry)) continue;
            await this.replaceByPin(id, entry, pin);
        }
    }

    private async replaceByPin(id: string, entry: InstalledPlugin, pin: known.KnownEntry) {
        const asked = known.addedByPin(pin, entry.permissions);
        if (asked.length > 0) {
            this.save(id, { ...entry, checkError: WITHDRAWN_NOTICE });
            return;
        }
        try {
            const zip = await downloadKnownZip(this.opts.fetch, pin);
            await this.activate(
                zip,
                pin.manifest,
                { url: pin.url, kind: 'index', autoUpdate: false },
                { how: 'by-itself' },
            );
        } catch (e) {
            /* Recovered: the copy stays not loaded (`isWithdrawn`) and says so in the core's
             * words; the next start or check tries again. The cause is logged here only. */
            log('replacing withdrawn %s failed: %s', id, errorText(e));
            this.save(id, { ...this.entry(id), checkError: WITHDRAWN_NOTICE });
        }
    }

    /** Installs the pending updates that may install themselves and whose games aren't running. */
    applyWaitingUpdates(): Promise<void> {
        return this.serial(() => this.applyWaiting());
    }

    /* an index plugin that stays at this Mabel's pin (PLUGINS-102) */
    private heldAtPin(id: string, entry: InstalledPlugin): boolean {
        return entry.kind === 'index' && (this.opts.heldWithMabel?.(id) ?? false);
    }

    /* this Mabel's own pin, when it is newer than what is installed, is the update at once, and
     * whatever the link names waits its day from the next check (PLUGINS-111). A pin that can't
     * install by itself (it asks for something new, or its zip is recorded as failed) takes the
     * place only while the link names nothing newer: else it would shut the link's newer version
     * out for as long as this Mabel runs. The card's own offer of the pin stays. */
    private withOwnPin(id: string, entry: InstalledPlugin, pin: known.KnownEntry | undefined) {
        if (!pin || !known.pinIsNewer(pin, entry.version)) return entry;
        const pinned = pinnedEntry(
            { fileGrants: this.opts.fileGrants },
            entry,
            pin,
            this.installedManifest(id),
        );
        const linkVersion = entry.pending?.manifest.version;
        const linkIsNewer =
            linkVersion !== undefined && compareVersions(linkVersion, pin.version) > 0;
        return linkIsNewer && !this.installsItself(pinned) ? entry : pinned;
    }

    /* a held plugin's waiting update is this Mabel's pin when it is newer: no request */
    private holdPins(): void {
        for (const [id, entry] of Object.entries(this.state.plugins)) {
            const pin = known.knownEntry(id, this.index);
            if (!pin || !this.heldAtPin(id, entry)) continue;
            const next = pinnedEntry(
                { fileGrants: this.opts.fileGrants },
                entry,
                pin,
                this.installedManifest(id),
            );
            if (!samePending(next.pending, entry.pending)) this.save(id, next);
        }
    }

    private async applyWaiting(): Promise<void> {
        /* the one Updates switch off means nothing installs by itself, whatever has waited out its
         * day (PLUGINS-100); "Update now" and "Allow and update" don't pass here. Read before each
         * plugin, and again just before its swap (PLUGINS-110): a switch turned off while an earlier
         * plugin downloaded holds the rest */
        if (!this.updatesAllowed()) return;
        this.holdPins();
        for (const [id, entry] of Object.entries(this.state.plugins)) {
            if (!this.updatesAllowed()) return;
            /* only a check that named the same zip a day on (or the player's own first look) lets it go */
            if (!entry.pending?.waitedOut || !this.installsItself(entry)) continue;
            if (this.retryAfterCheck.has(id)) continue;
            if (this.opts.isRunning(this.gamesOf(id, entry))) continue;
            await this.applyPending(id, 'by-itself', undefined, () => this.updatesAllowed()).catch(
                (e: unknown) => {
                    /* a failure waits for the next hourly check, whatever it was: a zip of up to 64 MB
                     * isn't fetched every minute (PLUGINS-37). A version that failed its checks or
                     * its load is said at the plugin (`activate`); any other failure (a dropped
                     * connection, a full disk) records no zip, so that check tries it again
                     * (PLUGINS-09). Shown in the cog */
                    this.retryAfterCheck.add(id);
                    if (e instanceof RejectedVersion) return;
                    this.save(id, {
                        ...this.entry(id),
                        checkError: `the update failed: ${errorText(e)}`,
                    });
                },
            );
        }
    }

    /* the manifest of the copy installed under `id`, even one the loader leaves out (a version the
     * index took back, PLUGINS-99), else the loaded one */
    private manifestInUse(id: string): PluginManifest | undefined {
        if (this.find(id)) {
            const read = readPluginManifest(path.join(this.pluginsDir, id));
            if ('manifest' in read) return read.manifest;
        }
        return this.installedManifest(id);
    }

    /* the manifest of the version in use, the one whose file lines an update never asks again */
    private installedManifest(id: string): PluginManifest | undefined {
        return this.opts.loaded().find(p => p.manifest.id === id)?.manifest;
    }

    /* the file lines an update to `next` asks for (FILES-10, 48): what the installed version didn't
     * pair, from `FileGrants.getAsked`, the one answer for the installer, the list and Settings.
     * `installed` is the version in use, when not the one loaded under this id. */
    private fileWantsOf(next: PluginManifest, installed?: PluginManifest): PluginPermission[] {
        const version = installed ?? this.installedManifest(next.id);
        return fileGrantPermissions(this.opts.fileGrants.getAsked(next, version));
    }

    /* what a pending update asks for now: a file line the player has since allowed elsewhere
     * (Review files, the map switch) no longer holds it; while the record can't be read, all
     * it asked for when found. A line stored under an older form of its key (a `*` folder part
     * before the mark, FILES-29) is still asked, as the line it is now (FILES-30): never
     * counted as allowed. What was found asks only for the lines the version in use didn't pair
     * (FILES-48); "Allow and update" shows again any other line not yet allowed before its yes
     * (`applyPending`). */
    private wantsNow(pending: NonNullable<InstalledPlugin['pending']>): PluginPermission[] {
        const found = this.opts.fileGrants.findUnaccepted(pending.manifest);
        if (found.kind === 'problem') return pending.wants;
        return currentWants(pending.wants, found.grants);
    }

    private installsItself(entry: InstalledPlugin): boolean {
        const pending = entry.pending;
        return (
            /* the `false` saved with an index install was nobody's choice (PLUGINS-97) */
            (entry.kind === 'index' || entry.autoUpdate) &&
            pending !== null &&
            /* an unreadable record shows no lines to wait for: nothing installs until it reads (FILES-07) */
            this.opts.fileGrants.problem() === null &&
            this.wantsNow(pending).length === 0 &&
            pending.bundle.sha256 !== entry.failedSha256
        );
    }

    private takenBack(
        id: string,
        entry: InstalledPlugin,
        pending: NonNullable<InstalledPlugin['pending']>,
    ) {
        const pin = known.knownEntry(id, this.index);
        const what = { version: pending.manifest.version, sha256: pending.bundle.sha256 };
        return known.takenBackFor(entry.kind, pin, what);
    }

    /* The grants of `manifest` a yes covers, when the card listed every line now asked (its keys
     * are `sent`, none from an older page); null when a line is asked that it did not list, or a
     * key names no line of the manifest (FILES-48). Throws while the record can't be read. */
    private linesShown(manifest: PluginManifest, sent: readonly string[] = []): FileGrant[] | null {
        const listed = new Set(sent);
        const asked = this.opts.fileGrants.getAsked(manifest, this.installedManifest(manifest.id));
        if (!asked.every(g => listed.has(fileLineKey(g)))) return null;
        const lines = pluginFileGrants(manifest).filter(g => listed.has(fileLineKey(g)));
        return lines.length === listed.size ? lines : null;
    }

    private updatesAllowed(): boolean {
        return this.opts.updatesOn?.() !== false;
    }

    /* `stillAllowed` is asked just before the swap, after the zip is fetched: false leaves the
     * update waiting (PLUGINS-110) */
    private async applyPending(
        id: string,
        how: HowInstalled,
        fileKeys?: readonly string[],
        stillAllowed: () => boolean = () => true,
    ): Promise<void> {
        const entry = this.entry(id);
        const pending = entry.pending;
        guard(pending, `${id} has no update waiting`);
        /* one found before the index took it back is dropped, whoever asks (PLUGINS-99) */
        const takenBack = this.takenBack(id, entry, pending);
        if (takenBack) {
            this.save(id, { ...entry, pending: null });
            throw new Error(`${id}'s waiting update was taken back by Mabel`);
        }
        /* the yes covers exactly the file lines the card listed: one asking for a line not among
         * them (found since, or a page older than this core) is listed again first (FILES-48).
         * One installing itself records nothing, so it needs no lines shown */
        const lines = how === 'confirmed' ? this.linesShown(pending.manifest, fileKeys) : [];
        if (!lines) {
            const asked = this.opts.fileGrants.getAsked(
                pending.manifest,
                this.installedManifest(id),
            );
            const others = pending.wants.filter(w => !w.key.startsWith(FILE_GRANT_KEY_PREFIX));
            this.save(id, {
                ...entry,
                pending: { ...pending, wants: [...others, ...fileGrantPermissions(asked)] },
            });
            throw new Error(`${id}'s update changed since you looked at it: look again`);
        }
        /* an index plugin's zip stays on GitHub's hosts, at the address the core made (PLUGINS-97), and
         * one added by its github.com link stays there too (PLUGINS-104) */
        const onIndex = entry.kind === 'index';
        const zip = await downloadBundle(
            this.opts.fetch,
            pending.bundle,
            onIndex ? githubHost : hostsOfLink(entry.url),
        );
        const source = onIndex ? { ...entry, url: pending.bundle.url } : entry;
        if (!stillAllowed()) return;
        await this.activate(zip, pending.manifest, source, { how, lines });
    }

    /** Checks a zip and makes it the version in use. The working version waits until the new one
     * has loaded and is put back if it doesn't (PLUGINS-09): a version that fails is dropped,
     * recorded as the zip not to try again, and said at the plugin. */
    private async activate(
        zip: Buffer,
        published: PluginManifest | null,
        source: Pick<InstalledPlugin, 'url' | 'kind' | 'autoUpdate'>,
        install: HowAndLines,
    ): Promise<void> {
        const { how } = install;
        /* a yes the record can't take is refused before anything changes (FILES-07) */
        const recordsYes = how === 'added' || how === 'confirmed';
        const recordProblem = !recordsYes ? null : this.opts.fileGrants.problem();
        guard(!recordProblem, () => `${recordProblem}`);
        try {
            await this.activateChecked(zip, published, source, install);
        } catch (e) {
            if (!(e instanceof RejectedVersion)) throw e;
            /* said at the plugin the zip was published for, and its hash kept when the fault is of
             * its bytes (PLUGINS-36, 38) */
            const charged = chargeRejection(e, {
                sha256: sha256Of(zip),
                published,
                source,
                find: id => this.find(id),
            });
            if (charged.save) this.save(charged.save.id, charged.save.entry);
            throw charged.error;
        }
    }

    private async activateChecked(
        zip: Buffer,
        published: PluginManifest | null,
        source: Pick<InstalledPlugin, 'url' | 'kind' | 'autoUpdate'>,
        { how, lines }: HowAndLines,
    ): Promise<void> {
        const { manifest, files } = checkedZip(zip, published, this.opts.loaded());
        /* an earlier yes under this id never covers the plugin added now, not even when its own
         * yes fails to save after the swap below: its builds then wait for a Review (FILES-22) */
        if (how === 'added' || how === 'first-start') this.opts.fileGrants.forget(manifest.id);
        const { id, version } = manifest;
        /* another version of a plugin in use: an Allow holds no kind, so only those for builds both
         * versions list as the same kind are kept, none while the version in use can't be read, and
         * none for a plugin added over it (SETTINGS-126). It is done inside `commit`, once the new
         * version has loaded and just before its record is written, so a version this PC refuses
         * costs the player nothing, and one whose answers can't be saved is refused with the old
         * version back; before, the file is only checked to be readable and writable
         * (SETTINGS-906). A plugin not installed yet has none to keep or forget here
         * (SETTINGS-125) */
        const inUse = this.find(id) !== undefined || this.installedManifest(id) !== undefined;
        const kept =
            how === 'added' || how === 'first-start'
                ? []
                : keptBuilds(this.manifestInUse(id), manifest);
        if (inUse) this.opts.checkBuildAllows?.();
        const staged = unpackToStaging(this.opts.root, files, id);
        const installed: InstalledPlugin = {
            ...source,
            version,
            sha256: sha256Of(zip),
            permissions: pluginPermissions(manifest, PERMISSION_CONTEXT),
            installedAt: this.opts.now(),
            failedSha256: null,
            pending: null,
            checkError: null,
        };
        try {
            await swapAndLoad(this.swapDeps(), {
                before: this.state,
                staged: staged.dir,
                manifest,
                working: this.find(id)?.version ?? null,
                sha256: installed.sha256,
                /* the record and the end of the mark in one write: a crash between would leave
                 * the new version recorded and the working copy put back */
                commit: () => {
                    /* before the record: if this fails the old version is put back; if the process
                     * dies after it, the next start puts the old one back. The worst case is an
                     * Allow asked for again, never one the new version did not earn */
                    if (inUse) this.forgetAllows(id, version, kept);
                    this.write({
                        ...this.state,
                        loading: null,
                        plugins: { ...this.state.plugins, [id]: installed },
                        wanted: withoutWanted(this.state, id).wanted,
                        removed: withRemoved(this.state, id, false).removed,
                    });
                },
            });
        } finally {
            staged.cleanup();
        }
        this.retryAfterCheck.delete(id);
        /* the player confirmed this zip, its file lines shown (FILES-10); one installing itself
         * asked for nothing new */
        log('installed %s %s from %s', id, version, source.url);
        if (how === 'added' || how === 'confirmed') {
            recordYes(this.opts.fileGrants, manifest, lines);
            markInstalledByPlayer(this.opts.root, id, this.opts.now());
        }
    }

    private forgetAllows(
        id: string,
        version: string,
        kept: ReadonlyArray<{ gameId: string; buildId: string }>,
    ): void {
        try {
            this.opts.keepBuildAllows?.(id, kept);
        } catch (cause) {
            throw new Error(
                `${id} ${version} was not installed, because a saved answer could not be updated: ${errorText(cause)}`,
                { cause },
            );
        }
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

    private swapDeps(): SwapDeps {
        return {
            root: this.opts.root,
            inspect: this.opts.inspect,
            pcProblem: this.opts.pcProblem ?? (() => null),
            reload: this.opts.reload,
            loaded: this.opts.loaded,
            openFailed: this.opts.openFailed ?? (() => false),
            write: state => this.write(state),
            resync: () => {
                this.state = readInstallState(this.opts.root);
            },
        };
    }

    /* A mark still there is an install that never finished: settled first, or the operation is
     * refused, naming the plugin (PLUGINS-33). An earlier run's stopped the process: its zip is
     * recorded (PLUGINS-41). */
    private async settlePending(): Promise<void> {
        const mark = this.state.loading;
        if (mark === null) return;
        try {
            settleInstall(this.opts.root, { recordFailure: mark === this.startMark });
            this.state = readInstallState(this.opts.root);
        } catch (e) {
            log('%s: the unfinished install is still not settled: %s', mark.id, errorText(e));
            throw new Error(
                `${mark.id}'s last update isn't finished and can't be put right yet: restart Mabel`,
            );
        }
        await this.opts.reload();
    }

    /** Runs `op` after every earlier one; refuses all of them while the saved state is damaged. */
    private serial<T>(op: () => Promise<T>): Promise<T> {
        const damaged = this.damaged;
        const run = this.queue.then(async () => {
            guard(!damaged, `plugin installs are off: ${damaged}`);
            await this.settlePending();
            return op();
        });
        this.queue = run.catch(() => undefined);
        return run;
    }
}
