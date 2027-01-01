import path from 'node:path';
import { buildPin, isWithin, judgeFolder, plainPluginText } from '@mabelguide/sdk';
import type { PluginManifest } from '@mabelguide/sdk';
import { shown, type PcGameFolders } from '../game-folders/game-folders.js';
import { shownProgramName } from './reading-now.js';

/*
 * What the daemon observed about a program a plugin asks to read (docs/specs/settings.md,
 * SETTINGS-110, 111): facts only. The words are the web's (SETTINGS-116): a warning leaves here as
 * its kind, and never carries a sentence of a plugin's or a game's.
 */

export type Warning =
    | { kind: 'build-not-listed' }
    | { kind: 'outside-game-folders' }
    | { kind: 'hidden-in-home' }
    | { kind: 'path-unseen' }
    | { kind: 'folder-unchecked' }
    | { kind: 'also-wanted'; pluginId: string; plugin: string }
    | { kind: 'found-running' };

export type Started = 'through-mabel' | 'found-running';

/** How a build was matched, by the kind its manifest gives it (SETTINGS-48). */
export type MatchedBy = 'build-id' | 'image';

type Game = PluginManifest['games'][number];

/** A manifest's words as a screen shows them: plain, one line, cut (SETTINGS-30). */
export const shownText = (text: string): string => plainPluginText(text) ?? '';

/** What a screen says for a game the player chose Never for (SETTINGS-108): the game's and the
 * plugin's words, or the game id when the plugin is not loaded. */
export const neverLine = (
    found: { game: { title: string }; owner: { name: string } } | null,
    gameId: string,
): string =>
    `Not read: you chose Never for ${shownText(found?.game.title ?? gameId)} with ${shownText(found?.owner.name ?? '')}.`;

/** The PC's journal line for a game asked about with no screen open: both names are manifest text,
 * written as text (SETTINGS-30, 109). */
export const noScreenLine = (
    found: { game: { title: string }; owner: { name: string } } | null,
    gameId: string,
): string =>
    `[consent] no screen is open: nothing is read of ${shownText(found?.game.title ?? gameId)} for ${shownText(found?.owner.name ?? '')} until you answer`;

export function matchedBy(game: Game, buildId: string | null): MatchedBy | null {
    const build = game.builds?.find(b => b.id === buildId);
    if (!build) return null;
    return buildPin(build).kind === 'image' ? 'image' : 'build-id';
}

/** The program's file as a screen names it: `~/…`, or only its last part outside home
 * (SETTINGS-43). The command line is never read. */
export function shownFile(exePath: string, pc: PcGameFolders): string {
    return shown(exePath, pc.homePath);
}

/* an unknown path is never taken as safe: one the run refused to show says so (SETTINGS-104, 368) */
function unseenPathWarning(pathRefused: true | undefined): Warning | null {
    return pathRefused ? { kind: 'path-unseen' } : null;
}

/** Where the executable is, judged as a folder is (SETTINGS-40..42): null when it lies in a game
 * folder, else the warning. A path that can't be resolved can't be shown to be in one. */
function fileWarning(exePath: string, pc: PcGameFolders): Warning | null {
    let dir: string;
    try {
        dir = pc.host.realFolder(path.dirname(exePath));
    } catch (e) {
        /* Recovered: a folder that can't be resolved can't be shown to be a game folder or a hidden
         * one, so it is said as its own warning, never as the plain "outside" sentence (SETTINGS-624) */
        void e;
        return { kind: 'folder-unchecked' };
    }
    if (judgeFolder(pc.host.ruleForm(dir), pc).verdict === 'game') return null;
    const home = pc.homePath;
    const hidden =
        isWithin(dir, home) &&
        dir
            .slice(home.length + 1)
            .split(/[/\\]/)
            .some(part => part.startsWith('.'));
    return { kind: hidden ? 'hidden-in-home' : 'outside-game-folders' };
}

/** Whether "found running" is worth a warning: a Windows run is always found running, never
 * started by Mabel, so there it tells the player nothing (SETTINGS-622). The run itself
 * decides, not the build's name. */
const isFoundRunningNews = (started: Started, windowsRun: boolean): boolean =>
    started === 'found-running' && !windowsRun;

export interface FactsInput {
    owner: PluginManifest;
    game: Game;
    buildId: string | null;
    /** the executable's real path as the OS gave it, or null when it couldn't be read */
    exePath: string | null;
    /** the OS refused the path (not: the process is gone), so where the file is can't be decided (SETTINGS-368) */
    pathRefused?: true;
    started: Started;
    /** the program is a Windows run the daemon found and checked (WINGAME-10), not a name */
    windowsRun?: true;
    others: readonly PluginManifest[];
    pc: PcGameFolders;
}

export interface Facts {
    /** the path as shown, or null; the caller sends it only to a screen that may change settings */
    file: string | null;
    matchedBy: MatchedBy | null;
    warnings: Warning[];
}

/** The warnings of SETTINGS-111 and 368, from what the daemon saw. */
export function factsOf(input: FactsInput): Facts {
    const { owner, game, buildId, exePath, pathRefused, started, others, pc } = input;
    const windowsRun = input.windowsRun === true;
    const warnings: Warning[] = [];
    if (buildId === null || !(game.builds ?? []).some(b => b.id === buildId))
        warnings.push({ kind: 'build-not-listed' });
    /* an unknown path is never taken as safe (SETTINGS-104, 368) */
    const where = exePath === null ? unseenPathWarning(pathRefused) : fileWarning(exePath, pc);
    if (where) warnings.push(where);
    for (const other of others) {
        if (other.id === owner.id) continue;
        const listsIt =
            buildId !== null && other.games.some(g => (g.builds ?? []).some(b => b.id === buildId));
        if (listsIt)
            warnings.push({
                kind: 'also-wanted',
                pluginId: other.id,
                plugin: shownText(other.name),
            });
    }
    if (isFoundRunningNews(started, windowsRun)) warnings.push({ kind: 'found-running' });
    return {
        file: exePath === null ? null : shownFile(exePath, pc),
        matchedBy: matchedBy(game, buildId),
        warnings,
    };
}

export { shownProgramName };
