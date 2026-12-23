import { z } from 'zod';
import type { PluginManifest } from '@gameslate/sdk';
import { foundHolds } from '../game-folders/input-folders.js';
import type { PluginControl } from './control.js';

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

const gameOf = (control: PluginControl, gameId: string): Game | undefined =>
    control
        .manifests()
        .flatMap(p => p.manifest.games)
        .find(g => g.id === gameId);

/** A program was matched to a game its plugin builds maps for: the PC looks where it runs from
 * (GAMEDIR-01). Never throws: a failure is logged and nothing is offered. */
export function seenProgram(
    control: PluginControl,
    program: { gameId: string; pid: number },
    log: (line: string) => void,
): void {
    const game = gameOf(control, program.gameId);
    if (!game || !control.loadedPlugins().assets.has(game.id)) return;
    try {
        control.pcFolders().running?.seen(game, program.pid);
    } catch (e) {
        /* Recovered: no folder is offered; the game's own reading goes on */
        log(`[folders] ${game.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
}

/** The route for the player's yes or no to the folder found for a game (GAMEDIR-08): the PC
 * looks again now, and a folder that isn't the one offered records nothing. */
export function foundFolderPosts(
    control: PluginControl,
): Record<string, (body: unknown) => string | null> {
    return {
        '/api/plugins/game-folder': body => {
            const { gameId, id, use } = FolderAnswerSchema.parse(body);
            const game = gameOf(control, gameId);
            const pc = control.pcFolders();
            if (!game || !pc.running) return 'nothing offers a folder for that game';
            return pc.running.answer(game, { id, use }, pc, foundHolds(game, pc));
        },
    };
}
