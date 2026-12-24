import { z } from 'zod';
import type { PluginManifest } from '@gameslate/sdk';
import { askableFolder } from '../game-folders/agreed-folders.js';
import type { PluginControl } from './control.js';
import { FileGrants } from './file-grants.js';

/*
 * The folder a running game was found in, and the player's answer (docs/specs/game-folder.md,
 * GAMEDIR-01, 02, 08): what PluginControl hands to the record of agreed folders.
 */

type Game = PluginManifest['games'][number];

/** The player's answer to the folder the PC found a game running from: the offer's id, never a
 * path (GAMEDIR-08). */
const FolderAnswerSchema = z.object({
    gameId: z.string().max(100),
    id: z.string().max(100),
    use: z.boolean(),
});

const gameOf = (
    control: PluginControl,
    gameId: string,
): { pluginId: string; game: Game } | undefined =>
    control
        .manifests()
        .flatMap(p => p.manifest.games.map(game => ({ pluginId: p.manifest.id, game })))
        .find(g => g.game.id === gameId);

/** A program was matched to a game its plugin builds maps for: the PC looks where it runs from
 * (GAMEDIR-01). Never throws: a failure is logged and nothing is offered. */
export function seenProgram(
    control: PluginControl,
    program: { gameId: string; pid: number },
    log: (line: string) => void,
): void {
    const found = gameOf(control, program.gameId);
    if (!found || !control.loadedPlugins().assets.has(found.game.id)) return;
    try {
        control.pcFolders().running?.seen(found.game, program.pid);
    } catch (e) {
        /* Recovered: no folder is offered; the game's own reading goes on */
        log(`[folders] ${found.game.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
}

/** The game stopped: the folder its run found is no longer offered (GAMEDIR-02). */
export function programGone(control: PluginControl, gameId: string): void {
    control.pcFolders().running?.gone(gameId);
}

/** The route for the player's yes or no to the folder found for a game (GAMEDIR-08): the PC
 * looks again now, and a folder that isn't the one offered records nothing. */
export function foundFolderPosts(
    control: PluginControl,
): Record<string, (body: unknown) => string | null> {
    return {
        '/api/plugins/game-folder': body => {
            const { gameId, id, use } = FolderAnswerSchema.parse(body);
            const found = gameOf(control, gameId);
            const pc = control.pcFolders();
            if (!found || !pc.running) return 'nothing offers a folder for that game';
            const { pluginId, game } = found;
            return pc.running.answer({ pluginId, game }, { id, use }, pc, askableFolder(game, pc));
        },
    };
}

/** The plugins' file grants, wired so that forgetting a plugin's grants forgets the folders agreed
 * to for it too (GAMEDIR-15, FILES-22). A function of its own so a test sees the wiring: with the
 * callback left out nothing else notices. */
export function fileGrantsForgettingFolders(
    configDir: string,
    log: (line: string) => void,
    control: () => PluginControl,
): FileGrants {
    return new FileGrants(configDir, log, id => control().pcFolders().running?.forgetPlugin(id));
}
