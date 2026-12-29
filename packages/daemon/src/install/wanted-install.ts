import createDebug from 'debug';
import { guard, type PluginManifest } from '@gameslate/sdk';
import { downloadKnownZip, NetworkFailure, type FetchFn } from './fetch-plugin.js';
import { RejectedVersion } from './install-rejected.js';
import type { InstallState } from './install-state.js';
import { addedByPin, knownEntry, type KnownEntry } from './known-plugins.js';
import {
    withChoice,
    withChosenMissing,
    withoutMark,
    withoutWanted,
    withReason,
} from './wanted-choice.js';
import { readWantedFile } from './wanted-file.js';

/*
 * Reading the installer's choice and trying one plugin of it (PLUGINS-61 to 64, 67): the installer
 * runs these one at a time (its `serial`), through what it lends in `WantedHost`.
 */

const log = createDebug('gameslate:install');

/** What one try at a wanted plugin came to (PLUGINS-64, 65): `network` is the only kind tried
 * again by itself. */
export type WantedOutcome =
    | { kind: 'installed' }
    | { kind: 'here' }
    | { kind: 'waits'; reason: string }
    | { kind: 'network'; reason: string }
    | { kind: 'failed'; reason: string };

export const NOT_INSTALLED = 'it could not be installed';
export const WAITS_FOR_YES = 'it asks for more than you were shown';

export interface WantedHost {
    state(): InstallState;
    write(state: InstallState): void;
    index: readonly KnownEntry[];
    fetch: FetchFn;
    /** whether a copy is recorded or loaded under this id */
    isHere(id: string): boolean;
    /** installs the zip as a first start (PLUGINS-63) */
    install(zip: Buffer, pin: { url: string; manifest: PluginManifest }): Promise<void>;
}

/** Reads the file and records the choice; the reason it can't be read, or null. A missing file
 * wants nothing and an unreadable one installs nothing: neither is ever "all" (PLUGINS-26). */
export function adoptChoice(host: WantedHost, file: string): string | null {
    const read = readWantedFile(file, host.index.length);
    /* a zip's file says "all" for a hand-unpacked folder, and the installer's default is "all" too
     * (nobody chose): neither replaces a recorded choice (PLUGINS-81) */
    const noChoiceOfTheirs = read.kind === 'read' && (read.fromZip || read.byDefault);
    if (read.kind === 'read' && !(noChoiceOfTheirs && host.state().chosen !== null)) {
        const next = withChoice(host.state(), read.choice, host.index, id => host.isHere(id));
        if (next !== host.state()) host.write(next);
    }
    if (read.kind !== 'unreadable') {
        /* a build with no plugins reads a choice that a build with them left empty (PLUGINS-86) */
        const again = withChosenMissing(host.state(), host.index, id => host.isHere(id));
        if (again !== host.state()) host.write(again);
    }
    return read.kind === 'unreadable' ? read.reason : null;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Fetches and installs one wanted plugin's pinned zip. What can't be installed stays wanted, with
 * its reason in the core's words; the caller decides whether to try again. */
export async function tryWanted(
    host: WantedHost,
    id: string,
    again = false,
): Promise<WantedOutcome> {
    const { wanted } = host.state();
    const want = Object.hasOwn(wanted, id) ? wanted[id] : undefined;
    guard(want, `${id} isn't a plugin the installer chose`);
    const pin = knownEntry(id, host.index);
    if (!pin) {
        /* a newer core's index no longer holds it: nothing can be fetched, and no reason would
         * be kept to say so */
        log('%s is wanted but this GameSlate no longer holds it: dropped', id);
        host.write(withoutWanted(host.state(), id));
        return { kind: 'failed', reason: NOT_INSTALLED };
    }
    if (host.isHere(id) || host.state().hidden.includes(id)) {
        /* hidden wins over the file: the player shows it again in Settings */
        host.write(withoutWanted(host.state(), id));
        return { kind: 'here' };
    }
    if (want.failedSha256 !== null) {
        if (want.failedSha256 === pin.sha256 && !again) {
            return { kind: 'failed', reason: want.reason ?? NOT_INSTALLED };
        }
        host.write(withoutMark(host.state(), id));
    }
    if (addedByPin(pin, want.permissions).length > 0) {
        host.write(withReason(host.state(), id, WAITS_FOR_YES));
        return { kind: 'waits', reason: WAITS_FOR_YES };
    }
    let zip: Buffer;
    try {
        zip = await downloadKnownZip(host.fetch, pin);
    } catch (e) {
        /* Reported: kept at the plugin's wanted entry for Settings → Plugins to say, and returned
         * to the loop; the start goes on (PLUGINS-64). The download's words are the core's own,
         * built from the pin's URL and the status. */
        return stays(host, id, e, true);
    }
    try {
        await host.install(zip, pin);
        return { kind: 'installed' };
    } catch (e) {
        /* Reported: as above; only the core's own errors keep their words, for what installing
         * threw may carry a plugin's own text (PLUGINS-64) */
        return stays(host, id, e, e instanceof RejectedVersion || e instanceof NetworkFailure);
    }
}

/** Records why `id` stays wanted and says what came of the try: the error's words when they are
 * the core's own, else a fixed sentence (the detail goes to the debug log only). */
function stays(host: WantedHost, id: string, e: unknown, ownWords: boolean): WantedOutcome {
    log('first start: %s not installed: %s', id, errorText(e));
    const reason = ownWords ? errorText(e) : NOT_INSTALLED;
    host.write(withReason(host.state(), id, reason));
    return { kind: e instanceof NetworkFailure ? 'network' : 'failed', reason };
}
