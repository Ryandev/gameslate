import createDebug from 'debug';
import { pluginPermissions } from '@gameslate/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { knownEntry, type KnownEntry } from './known-plugins.js';
import type { InstallState } from './install-state.js';
import type { Choice } from './wanted-file.js';

/*
 * What the installer's choice does to `installed.json` (PLUGINS-26, 62, 67): pure functions from
 * one state to the next, so the installer's own file stays about installing.
 */

const log = createDebug('gameslate:install');

/** The state after a choice is read: a new `installId` makes it the recorded choice and its ids,
 * those of the index not already here, the wanted ones. The same `installId` changes nothing,
 * whatever has been installed or removed since (PLUGINS-62, 67). */
export function withChoice(
    state: InstallState,
    choice: Choice,
    index: readonly KnownEntry[],
    isHere: (id: string) => boolean,
): InstallState {
    if (state.chosen?.installId === choice.installId) return state;
    const wanted: InstallState['wanted'] = {};
    for (const id of choice.ids) {
        const pin = knownEntry(id, index);
        if (!pin) {
            log('plugins-wanted.json names %s, which this GameSlate does not hold: left out', id);
        } else if (!isHere(id) && !state.hidden.includes(id)) {
            wanted[id] = {
                permissions: pluginPermissions(pin.manifest, PERMISSION_CONTEXT),
                reason: null,
                failedSha256: null,
            };
        }
    }
    /* a new choice brings back what the player removed under the last one (PLUGINS-05) */
    return { ...state, chosen: choice, wanted, removed: [] };
}

/** The state with each id of the recorded choice that is not here wanted again (PLUGINS-86): a
 * choice read by a build that held plugins left them out of `wanted`, and a later build without
 * them has nothing to show for it. Not an id the player removed or hid, one already wanted, or
 * one the index no longer holds (PLUGINS-67). */
export function withChosenMissing(
    state: InstallState,
    index: readonly KnownEntry[],
    isHere: (id: string) => boolean,
): InstallState {
    if (state.chosen === null) return state;
    const wanted = { ...state.wanted };
    let added = false;
    for (const id of state.chosen.ids) {
        const pin = knownEntry(id, index);
        if (
            pin &&
            !Object.hasOwn(wanted, id) &&
            !isHere(id) &&
            !state.hidden.includes(id) &&
            !state.removed.includes(id)
        ) {
            wanted[id] = {
                permissions: pluginPermissions(pin.manifest, PERMISSION_CONTEXT),
                reason: null,
                failedSha256: null,
            };
            added = true;
        }
    }
    return added ? { ...state, wanted } : state;
}

/** The state with `id` noted as removed by the player, or as no longer removed (PLUGINS-86). */
export function withRemoved(state: InstallState, id: string, removed: boolean): InstallState {
    const others = state.removed.filter(r => r !== id);
    if (!removed && others.length === state.removed.length) return state;
    return { ...state, removed: removed ? [...others, id] : others };
}

/** The state with `id` hidden or shown (PLUGINS-67). A hidden built-in plugin isn't wanted: it
 * isn't loaded and has no record, so it would be fetched as a copy under `plugins/`. */
export function withHidden(state: InstallState, id: string, hidden: boolean): InstallState {
    const others = state.hidden.filter(h => h !== id);
    const next = { ...state, hidden: hidden ? [...others, id] : others };
    return hidden ? withoutWanted(next, id) : next;
}

/** The state with `id` no longer wanted (installed, removed, or found here). */
export function withoutWanted(state: InstallState, id: string): InstallState {
    const { [id]: _done, ...rest } = state.wanted;
    return { ...state, wanted: rest };
}

/** The state with the failed-zip mark of `id`'s wanted entry cleared (Try again, or a newer pin). */
export function withoutMark(state: InstallState, id: string): InstallState {
    const entry = Object.hasOwn(state.wanted, id) ? state.wanted[id] : undefined;
    if (!entry) return state;
    return { ...state, wanted: { ...state.wanted, [id]: { ...entry, failedSha256: null } } };
}

/** The state with the reason `id` isn't installed yet, kept at its wanted entry. */
export function withReason(state: InstallState, id: string, reason: string): InstallState {
    const entry = Object.hasOwn(state.wanted, id) ? state.wanted[id] : undefined;
    if (!entry) return state;
    return {
        ...state,
        wanted: { ...state.wanted, [id]: { ...entry, reason: reason.slice(0, 300) } },
    };
}
