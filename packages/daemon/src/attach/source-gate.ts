import type { PcGameFolders } from '../game-folders/game-folders.js';
import { gameFolderChoices } from '../game-folders/agreed-folders.js';
import type { PinnedSource } from '../config/build-pins.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { ReadingGate } from './launch-wrapper.js';
import type { ReadingBlocks } from './reading-blocks.js';
import { shownProgramName } from './reading-now.js';

/* Which memory sources may read: the plugin's live switch, then the player's blocks
 * (SETTINGS-73, 78). The block file is read at each ask. */
export class SourceGate {
    constructor(
        private readonly loaded: LoadedPlugins,
        private readonly blocks: Pick<ReadingBlocks, 'now'>,
        /** why the answers file can't be used, or null: nothing is read while it can't (SETTINGS-290) */
        private readonly answersProblem: () => string | null = () => null,
    ) {}

    /** Why a file can't be used (everything is then blocked), or null (SETTINGS-78, 290). */
    problem(): string | null {
        const now = this.blocks.now();
        return now.kind === 'problem' ? now.reason : this.answersProblem();
    }

    live(): PinnedSource[] {
        const on = this.switchedOn();
        const blocked = this.blockedAmong(on);
        return on.filter(s => !blocked.includes(s));
    }

    /** The sources whose game is followed live: its own switch is on, and its plugin's old switch is
     * not held off (SETTINGS-267, 270). While a file can't be used every source with a plugin is
     * listed, so `blocked()` says why none is read. */
    switchedOn(): PinnedSource[] {
        const now = this.blocks.now();
        return this.loaded.sources.filter(s => {
            const owner = this.loaded.plugins.find(p =>
                p.manifest.games.some(g => g.id === s.gameId),
            );
            if (!owner) return false;
            if (now.kind === 'problem' || this.answersProblem() !== null) return true;
            return !now.liveOff.has(s.gameId) && !now.heldLive.has(owner.manifest.id);
        });
    }

    blocked(): PinnedSource[] {
        return this.blockedAmong(this.switchedOn());
    }

    private blockedAmong(on: PinnedSource[]): PinnedSource[] {
        const now = this.blocks.now();
        if (now.kind === 'problem' || this.answersProblem() !== null) return on;
        return on.filter(s => now.games.has(s.gameId));
    }

    titleOf(gameId: string): string {
        const game = this.loaded.plugins.flatMap(p => p.manifest.games).find(g => g.id === gameId);
        return shownProgramName(game?.title ?? gameId) ?? gameId;
    }

    /** Whether a loaded plugin names the game: only those can be newly blocked (SETTINGS-77). */
    offersGame(gameId: string): boolean {
        return this.loaded.plugins.some(p => p.manifest.games.some(g => g.id === gameId));
    }

    /** Whether the cog offers the folder for some game's maps (SETTINGS-76). */
    offersFolder(folder: string, pc: PcGameFolders): boolean {
        return this.loaded.plugins.some(p =>
            p.manifest.games.some(
                g =>
                    this.loaded.assets.has(g.id) &&
                    gameFolderChoices(g, pc, {
                        pluginId: p.manifest.id,
                        paired: false,
                    }).sources.some(s => s.folder === folder),
            ),
        );
    }
}

/** What a launch wrapper asks before it opens a game and at each poll (SETTINGS-74, 75, 78). */
export const wrapperGate = (control: {
    gameBlocked(gameId: string): boolean;
    gate(): SourceGate;
}): ReadingGate => ({
    refused: id => control.gameBlocked(id),
    titleOf: id => control.gate().titleOf(id),
    problem: () => control.gate().problem(),
});
