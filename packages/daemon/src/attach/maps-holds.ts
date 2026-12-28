import { addHeld, isHeld, isNoMaps, withNoMaps } from './permission-migration.js';
import type { PermissionHost } from './permission-writes.js';

/*
 * Which games and plugins cover a folder, and the game's own "build no maps" hold
 * (docs/specs/settings.md, SETTINGS-599, 670): what the permission writer asks when a folder
 * is switched off or on. The writer passes how a folder is blocked and how a change is mirrored for
 * an older GameSlate, so this holds no write path of its own.
 */

export interface HoldActions {
    /** blocks a folder, under its real path */
    blockFolder(folder: string): string | null;
    /** runs `mirror` once the store is written (SETTINGS-295) */
    mirrored(mirror: () => string | null): string | null;
    /** ends the plugin's old maps hold */
    dropHold(pluginId: string): string | null;
}

export class MapsHolds {
    constructor(
        private readonly host: PermissionHost,
        private readonly act: HoldActions,
    ) {}

    /** every loaded game whose maps may be built from the folder */
    gamesOfFolder(folder: string): { pluginId: string; gameId: string }[] {
        return this.host
            .loadedGames()
            .flatMap(p =>
                p.gameIds
                    .filter(gameId => this.host.foldersOf(gameId).includes(folder))
                    .map(gameId => ({ pluginId: p.pluginId, gameId })),
            );
    }

    /** every folder the cog offers any game of the plugin */
    foldersOfPlugin(pluginId: string): string[] {
        const games = this.host.loadedGames().find(p => p.pluginId === pluginId)?.gameIds ?? [];
        return [...new Set(games.flatMap(id => this.host.foldersOf(id)))];
    }

    /** every loaded plugin whose games' maps are built from the folder: each one's old maps switch
     * may hold it blocked (SETTINGS-286) */
    holdersOf(folder: string): string[] {
        return this.host
            .loadedGames()
            .map(p => p.pluginId)
            .filter(id => this.foldersOfPlugin(id).includes(folder));
    }

    /** A folder was switched on: it ends the hold of every plugin and game that covers it, else the
     * next pass blocks it again; each one's other folders stay blocked, as the hold had them. */
    releaseFor(folder: string): string | null {
        for (const pluginId of this.holdersOf(folder)) {
            const problem = this.releaseMapsHold(pluginId, folder);
            if (problem !== null) return problem;
        }
        for (const { gameId } of this.gamesOfFolder(folder)) {
            const problem = this.releaseGameHold(gameId, folder);
            if (problem !== null) return problem;
        }
        return null;
    }

    /* A plugin's old maps switch still held: the choice of a folder ends it, and every other folder
     * its games offer stays blocked (SETTINGS-286). Nothing happens for a plugin with no hold. */
    private releaseMapsHold(pluginId: string, chosen: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        if (!isHeld(perms.content, pluginId, 'assets')) return null;
        for (const folder of this.foldersOfPlugin(pluginId)) {
            if (folder === chosen) continue;
            const problem = this.act.blockFolder(folder);
            if (problem !== null) return problem;
        }
        const kept = this.holdOtherGames(pluginId, chosen);
        return kept ?? this.act.dropHold(pluginId);
    }

    /* the plugin's hold covered every game: ending it for the chosen folder's games leaves each other
     * game of the plugin with a hold of its own, with its folders blocked as they were (SETTINGS-286) */
    private holdOtherGames(pluginId: string, chosen: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        const games = this.host.loadedGames().find(p => p.pluginId === pluginId)?.gameIds ?? [];
        /* a sister game with no folder found yet is held too: its folder, when it turns up, starts off */
        const others = games.filter(
            id => this.host.offered(id)?.hasMaps && !this.host.foldersOf(id).includes(chosen),
        );
        if (others.length === 0) return null;
        return this.host.blocks.permissions.write(
            others.reduce((content, id) => withNoMaps(content, id, true), perms.content),
        );
    }

    /** The old plugin-wide maps switch off stands as a hold on the plugin (SETTINGS-286). */
    holdPlugin(pluginId: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        return this.host.blocks.permissions.write(addHeld(perms.content, pluginId, 'assets'));
    }

    /** The plugin-wide "maps on" ends each of its games' own holds too (SETTINGS-670). */
    clearGames(gameIds: readonly string[]): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        if (!gameIds.some(id => isNoMaps(perms.content, id))) return null;
        return this.host.blocks.permissions.write(
            gameIds.reduce((content, id) => withNoMaps(content, id, false), perms.content),
        );
    }

    /** A folder was switched off: every game it leaves with all its folders off is held, so a folder
     * offered to it later starts off too (SETTINGS-599, 670). The hold is the game's own: another
     * game of the plugin with a folder on keeps building. */
    holdFullyOff(folder: string, isOff: (folder: string) => boolean): string | null {
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        for (const { pluginId, gameId } of this.gamesOfFolder(folder)) {
            if (now.noMaps.has(gameId)) continue;
            const mine = this.host.foldersOf(gameId);
            if (mine.length === 0 || !mine.every(isOff)) continue;
            const held = this.holdGame(pluginId, gameId);
            if (held !== null) return held;
        }
        return null;
    }

    /** The game's hold written, and an older build's plugin-wide maps switch put off beside it: that
     * build has no per-game hold, and its switch is the nearest it has (SETTINGS-295, 670). */
    private holdGame(pluginId: string, gameId: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        return (
            this.host.blocks.permissions.write(withNoMaps(perms.content, gameId, true)) ??
            this.act.mirrored(() => this.host.legacy.switchOff(pluginId, 'assets'))
        );
    }

    /** The player switched one of a held game's folders on: the hold ends, and the game's other
     * folders stay blocked, as the hold had them. Nothing happens for a game with no hold. */
    private releaseGameHold(gameId: string, chosen: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        if (!isNoMaps(perms.content, gameId)) return null;
        for (const folder of this.host.foldersOf(gameId)) {
            if (folder === chosen) continue;
            const problem = this.act.blockFolder(folder);
            if (problem !== null) return problem;
        }
        const now = this.host.blocks.permissions.now();
        if (now.kind === 'problem') return now.reason;
        return this.host.blocks.permissions.write(withNoMaps(now.content, gameId, false));
    }
}
