import path from 'node:path';
import type { BuildAsk, PluginManifest } from '@gameslate/sdk';
import { gameFolderChoices, inputLocationFor } from '../game-folders/agreed-folders.js';
import { readableInputs } from '../game-folders/input-folders.js';
import { resolvedFolder, type PcGameFolders } from '../game-folders/game-folders.js';
import { lastRunOf } from '../assets/build-record.js';
import type { PluginControl } from './control.js';

type Game = PluginManifest['games'][number];

/** Whose game, and what the PC's folders are, for the folders a screen is offered. */
export interface AskedOf {
    pluginId: string;
    paired: boolean;
    pc: PcGameFolders;
}

/*
 * What the PC says to the first-run build question (docs/specs/first-run.md, FIRSTRUN-10 to 15):
 * the folder a build would use, whether the player said no (Not now, or a cancel or failure of this
 * very asset code, kept over a restart), and whether the game's files were looked for and not
 * found. `GET /api/plugins` carries it per game, so a page only draws it and the PC's launch build
 * and the question agree by sharing this rule.
 */

/** The first offered folder that builds all of the game's maps, is not blocked and holds files
 * (MAP-88): a source that builds only some of the maps (an N64 ROM "for icons") builds none of the
 * rest, and would record the game as built. */
export function buildFolder(control: PluginControl, game: Game, at: AskedOf): string | undefined {
    const { opts } = control;
    const { pc } = at;
    return gameFolderChoices(game, pc, at).sources.find(s => {
        /* a folder the player agreed to is named by an id the manifest doesn't have (GAMEDIR-08) */
        const location = inputLocationFor(game, s.folder, pc);
        if (!location || location.partial === true) return false;
        if (opts.blocks.folderProblem(s.folder, f => resolvedFolder(f, pc)) !== null) return false;
        const readable = readableInputs(s.folder, location, pc);
        return typeof readable !== 'string' && readable.inputs.length > 0;
    })?.folder;
}

/** How the last run of this asset code ended when it was the player's no: a cancel or a failure
 * (MAP-81, MAP-85), kept on disk, or in memory when the disk would not take it (MAP-105). A run
 * cut short, or a new asset code, is not one. */
export function endedOf(control: PluginControl, gameId: string, sha256: string): BuildAsk['ended'] {
    const last = lastRunOf(path.join(control.opts.localAssetsDir, gameId));
    if (last && !last.unfinished && last.sha256 === sha256) {
        if (last.outcome === 'failed' || last.outcome === 'cancelled') return last.outcome;
    }
    return control.outcomeUnkept(gameId, sha256) ? 'cancelled' : null;
}

/** The PC's answer for one game that can build maps. */
export function gameBuildOf(control: PluginControl, game: Game, at: AskedOf): BuildAsk | undefined {
    const installed = control.loadedPlugins().assets.get(game.id)?.assetCode;
    if (!installed) return undefined;
    /* what a paired screen is offered, so a folder that waits for its own yes (GAMEDIR-07) is
     * not "not found" to a screen that cannot be offered it */
    const choices = gameFolderChoices(game, at.pc, { ...at, paired: true });
    return {
        folder: buildFolder(control, game, at) ?? null,
        missing: choices.sources.length === 0 && !choices.found,
        declined: control.opts.buildQuestion?.isDeclined(game.id, at.pluginId) ?? false,
        ended: endedOf(control, game.id, installed.sha256),
    };
}
