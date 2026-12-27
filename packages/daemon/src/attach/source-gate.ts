import type { PcGameFolders } from '../game-folders/game-folders.js';
import { gameFolderChoices } from '../game-folders/agreed-folders.js';
import type { PinnedSource } from '../config/build-pins.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { ReadingGate } from './launch-wrapper.js';
import type { PluginSettings } from '../plugins/settings.js';
import type { ReadingBlocks } from './reading-blocks.js';
import { shownProgramName } from './reading-now.js';

/* Which memory sources may read: the plugin's live switch, then the player's blocks
 * (SETTINGS-73, 78). The block file is read at each ask. */
export class SourceGate {
    constructor(
        private readonly loaded: LoadedPlugins,
        private readonly settings: Pick<PluginSettings, 'snapshot'>,
        private readonly blocks: Pick<ReadingBlocks, 'now'>,
    ) {}

    /** Why the block file can't be used (everything is then blocked), or null (SETTINGS-78). */
    problem(): string | null {
        const now = this.blocks.now();
        return now.kind === 'problem' ? now.reason : null;
    }

    live(): PinnedSource[] {
        const on = this.switchedOn();
        const blocked = this.blockedAmong(on);
        return on.filter(s => !blocked.includes(s));
    }

    /** One read of plugins.json for the whole pass over the games. */
    switchedOn(): PinnedSource[] {
        const switches = this.settings.snapshot();
        return this.loaded.sources.filter(s => {
            const owner = this.loaded.plugins.find(p =>
                p.manifest.games.some(g => g.id === s.gameId),
            );
            return owner ? switches.isOn(owner.manifest.id, 'live') : false;
        });
    }

    blocked(): PinnedSource[] {
        return this.blockedAmong(this.switchedOn());
    }

    private blockedAmong(on: PinnedSource[]): PinnedSource[] {
        const now = this.blocks.now();
        if (now.kind === 'problem') return on;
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
