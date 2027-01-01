import debug from 'debug';
import { currentOs, processesOf, type GamePlugin } from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import { openStep } from './open-step.js';
import { waitsToRestart } from './restart-wait.js';

const log = debug('mabel:open-first');

/** Where a reader without a host log says a game's file wouldn't open. */
export const debugLog = (line: string): void => log('%s', line);

/* what each source was last refused with, so a reader that looks again every tick says it once */
const told = new WeakMap<GamePlugin, string>();
/* what the screens were last told of each source, until it opens and the word is taken back */
const said = new WeakMap<GamePlugin, string>();

/**
 * Opens a plugin by game's file for the game a reader found, and asks again whether the game is
 * still wanted, all before the reader opens the game's memory (GAMECODE-12): the open takes tens
 * of milliseconds, in which a switch may have been turned off. A one-file plugin has nothing to
 * open and is wanted as it was asked. False: no memory is to be opened (the refusal is logged once).
 */
export function openedFirst(
    plugin: GamePlugin,
    log: (line: string) => void,
    stillWanted: () => boolean,
    notice?: RefusalNotice,
): boolean {
    if (plugin.open === undefined) return true;
    const refusal = plugin.open();
    if (refusal !== null) {
        if (told.get(plugin) !== refusal) log(`[plugins] ${refusal}`);
        told.set(plugin, refusal);
        /* said until the daemon takes it: a daemon that is away hears it at a later tick */
        if (said.get(plugin) !== refusal && notice?.say(refusal)) said.set(plugin, refusal);
        return false;
    }
    told.delete(plugin);
    takeBack(plugin, notice);
    return stillWanted();
}

function takeBack(plugin: GamePlugin, notice: RefusalNotice | undefined): void {
    const before = said.get(plugin);
    if (before !== undefined && notice?.clear(before)) said.delete(plugin);
}

/* A plugin of one file the wrapper couldn't open: updated since the wrapper started, it is read again
 * as a game's file is (GAMECODE-13); else the player is told, in the core's words, until it opens. */
function notOpened(plugin: PinnedSource, reading: Reloadable, notice?: RefusalNotice): void {
    const fresh = reading.reload?.(plugin.pluginId);
    if (fresh) {
        reading.plugins = fresh;
        return;
    }
    const refusal = `The plugin ${plugin.pluginId} could not be started, so its games can't be read now.`;
    if (said.get(plugin) !== refusal && notice?.say(refusal)) said.set(plugin, refusal);
}

/** How a reader tells the player a game's file wouldn't open, once, and takes it back when it does (GAMECODE-26). */
export interface RefusalNotice {
    /* each answers whether the daemon took the word */
    say(refusal: string): boolean;
    clear(refusal: string): boolean;
}

/** What a launch wrapper reads with, as far as a reload goes: see `WrapperReading`. */
export interface Reloadable {
    plugins: readonly PinnedSource[];
    reload?: (pluginId: string) => readonly PinnedSource[] | null;
    gate: { refused(gameId: string): boolean };
}

/**
 * A wrapper's `openedFirst`. A file that no longer matches its manifest, with another version in
 * the plugin's folder, is a plugin updated while the game ran: the wrapper reads the folder again
 * and finds the game at its next tick with the new sources, with no problem recorded and no
 * restart spent (GAMECODE-13). Without another version the refusal stands (GAMECODE-10).
 */
export function openedOrReloaded(
    plugin: PinnedSource,
    reading: Reloadable,
    log: (line: string) => void,
    notice?: RefusalNotice,
): boolean {
    if (openedFirst(plugin, log, () => !reading.gate.refused(plugin.gameId), notice)) return true;
    const fresh = plugin.open === undefined ? null : reading.reload?.(plugin.pluginId);
    if (fresh) reading.plugins = fresh;
    return false;
}

/**
 * A wrapper's open of a plugin for the game it found in process `pid`: the plugin is opened before
 * the game's memory, then the gate and the process are asked again (the player may have blocked the
 * game, or the pid been reused: PLUGINLOAD-04), then a plugin by game's file is opened (GAMECODE-12).
 * False: no memory is to be opened.
 */
export async function openedForWrapper(
    plugin: PinnedSource,
    pid: number,
    reading: Reloadable & { opener: PluginOpener },
    notice?: RefusalNotice,
): Promise<boolean> {
    const started = processesOf(currentOs()).stat(pid)?.startTime;
    const step = await openStep(reading.opener, plugin, {
        stillAllowed: () => !reading.gate.refused(plugin.gameId) && !waitsToRestart(plugin),
        stillTheSame: () => processesOf(currentOs()).stat(pid)?.startTime === started,
    });
    if (step === 'failed') notOpened(plugin, reading, notice);
    if (step !== 'ready') return false;
    if (plugin.open === undefined) takeBack(plugin, notice);
    return openedOrReloaded(plugin, reading, debugLog, notice);
}
