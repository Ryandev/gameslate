import path from 'node:path';
import type { BuildAsk, PluginManifest } from '@mabelguide/sdk';
import { lookEveryTime, type FolderChecksAt } from '../game-folders/folder-checks.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { lastRunOf } from '../assets/build-record.js';
import { mapsHeldFor, type BlocksNow } from '../attach/reading-blocks.js';
import type { PluginControl } from './control.js';
import { nothingReadFrom } from './listed-places.js';
import type { ListingLook } from './listing-look.js';

type Game = PluginManifest['games'][number];

/** Whose game, and what the PC's folders are, for the folders a screen is offered. `checks`: the
 * folder checks of this request, kept a short while (SETTINGS-642); without them every look is
 * made now, as a build's start wants. */
export interface AskedOf {
    pluginId: string;
    paired: boolean;
    pc: PcGameFolders;
    checks?: FolderChecksAt;
    /** the blocks as the answer being made read them; without them they are read now */
    blocks?: BlocksNow;
}

const checksOf = (at: AskedOf): FolderChecksAt => at.checks ?? lookEveryTime(at.pc);

/*
 * What the PC says to the first-run build question (docs/specs/first-run.md, FIRSTRUN-10 to 15):
 * the folder a build would use, whether the player said no (Not now, or a cancel or failure of this
 * very asset code, kept over a restart), and whether the game's files were looked for and not
 * found. `GET /api/plugins` carries it per game, so a page only draws it and the PC's launch build
 * and the question agree by sharing this rule.
 */

/** The first offered folder that builds all of the game's maps, is not blocked and holds files
 * (MAP-88): a source that builds only some of the maps (an N64 ROM "for icons") builds none of the
 * rest, and would record the game as built. With none, one that builds some of them from the same kind
 * of files (MAP-652), but not while the folder the game runs from waits for the player's yes, which
 * the question is then about (FIRSTRUN-90). */
export function buildFolder(control: PluginControl, game: Game, at: AskedOf): string | undefined {
    const { pc } = at;
    /* the player's blocks are read now, never from what was kept (SETTINGS-644) */
    const blocks = at.blocks ?? control.opts.blocks.now();
    if (blocks.kind === 'problem') return undefined;
    /* a game held from building maps has no folder, one that appears while the daemon runs too
     * (SETTINGS-670): the Map must not ask for a build the PC refuses */
    if (mapsHeldFor(blocks, at.pluginId, game.id)) return undefined;
    const checks = checksOf(at);
    const { buildable, someMaps, readFrom } = checks.of(game, at);
    const isRead = (folder: string) => !nothingReadFrom({ look: { pc }, blocks }, folder, readFrom);
    const whole = buildable.find(isRead);
    if (whole !== undefined || someMaps.length === 0) return whole;
    /* only a paired screen is offered a found folder, so it is asked for as one (GAMEDIR-16) */
    const { found } = checks.of(game, { pluginId: at.pluginId, paired: true }).choices;
    return found ? undefined : someMaps.find(isRead);
}

/** How the last run of this asset code ended when it was the player's no: a cancel or a failure
 * (MAP-81, MAP-85), kept on disk, or in memory when the disk would not take it (MAP-105). A run
 * cut short, or a new asset code, is not one. */
export function endedOf(
    control: PluginControl,
    gameId: string,
    sha256: string,
    last = lastRunOf(path.join(control.opts.localAssetsDir, gameId)),
): BuildAsk['ended'] {
    if (last && !last.unfinished && last.sha256 === sha256) {
        if (last.outcome === 'failed' || last.outcome === 'cancelled') return last.outcome;
    }
    return control.outcomeUnkept(gameId, sha256) ? 'cancelled' : null;
}

/** The PC's answer for one game that can build maps. */
export function gameBuildOf(
    control: PluginControl,
    game: Game,
    asked: { pluginId: string; paired: boolean; look: ListingLook; blocks: BlocksNow },
): BuildAsk | undefined {
    const { look } = asked;
    const at = { ...asked, pc: look.pc, checks: look.checks };
    const installed = control.loadedPlugins().assets.get(game.id)?.assetCode;
    if (!installed) return undefined;
    /* what a paired screen is offered, so a folder that waits for its own yes (GAMEDIR-07) is
     * not "not found" to a screen that cannot be offered it */
    const choices = look.checks.of(game, { pluginId: at.pluginId, paired: true }).choices;
    return {
        folder: buildFolder(control, game, at) ?? null,
        missing: choices.sources.length === 0 && !choices.found,
        declined: control.opts.buildQuestion?.isDeclined(game.id, at.pluginId) ?? false,
        ended: endedOf(control, game.id, installed.sha256, look.lastRun(game.id)),
    };
}
