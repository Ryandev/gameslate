import type { PluginsResponse } from '@mabelguide/sdk';
import { nameOnScreen, resolvedFolder, type PcGameFolders } from '../game-folders/game-folders.js';
import { lookEveryTime, type FolderChecksAt } from '../game-folders/folder-checks.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { BlocksNow } from './reading-blocks.js';
import { shownProgramName, type ReadingRecord } from './reading-now.js';

/* What GET /api/plugins says of what is read and blocked (SETTINGS-71, 78, 79). */

/** What the readers say: their records, and the game whose state is arriving. */
export interface ReadingSource {
    records: readonly ReadingRecord[];
    activeGame: string | null;
}

/** A build by its version when the plugin gives one, else its name (SETTINGS-621, 664). */
const namedBuild = (build: { name: string; version?: string } | undefined) =>
    build === undefined ? undefined : (build.version ?? build.name);

/** The records, and the game whose state arrives with none: said as unknown, never left out. */
export function readingEntries(
    reading: ReadingSource,
    loaded: LoadedPlugins,
): PluginsResponse['reading'] {
    const { records, activeGame } = reading;
    const named = (gameId: string) => {
        const owner = loaded.plugins.find(p =>
            p.manifest.games.some(g => g.id === gameId),
        )?.manifest;
        const game = owner?.games.find(g => g.id === gameId);
        return {
            game,
            shown: {
                gameId,
                game: game?.title ?? gameId,
                plugin: owner ? { name: owner.name, version: owner.version } : null,
            },
        };
    };
    const known = records.map(r => {
        const { game, shown } = named(r.gameId);
        return {
            ...shown,
            known: true,
            program: r.program,
            pid: r.pid,
            build:
                namedBuild(game?.builds?.find(b => b.id === r.buildId)) ??
                (r.buildId === null ? null : shownProgramName(r.buildId.slice(0, 8))),
            how: r.how,
            since: new Date(r.since).toISOString(),
        };
    });
    if (activeGame === null || records.some(r => r.gameId === activeGame)) return known;
    const none = { program: null, pid: null, build: null, how: null, since: null };
    return [...known, { ...named(activeGame).shown, known: false, ...none }];
}

/** What the player blocked that no loaded plugin offers now, or why the file can't be used. */
export function blocksSummary(
    now: BlocksNow,
    loaded: LoadedPlugins,
    pc: PcGameFolders,
    checks: FolderChecksAt = lookEveryTime(pc),
): PluginsResponse['blocks'] {
    if (now.kind === 'problem') return { problem: now.reason, games: [], folders: [] };
    const games = new Set(loaded.plugins.flatMap(p => p.manifest.games.map(g => g.id)));
    /* real folders, so a block saved as a path matches the alias its folder is offered by */
    const offered = new Set(
        loaded.plugins.flatMap(p =>
            p.manifest.games.flatMap(g =>
                loaded.assets.has(g.id)
                    ? checks
                          .of(g, { pluginId: p.manifest.id, paired: false })
                          .choices.sources.map(s => resolvedFolder(s.folder, pc))
                    : [],
            ),
        ),
    );
    /* what a device is told of a saved folder: a `~/…` name as it is, any other by this start's
     * alias, never the real path (GAMEDIR-07, 44) */
    const named = (saved: string) =>
        saved.startsWith('~') ? saved : nameOnScreen(resolvedFolder(saved, pc, 'saved'), pc);
    /* a folder blocked by a link's name is saved under its own too: one folder, one row, by the name
     * the player pressed (SETTINGS-297) */
    const rows = new Map<string, string>();
    for (const saved of now.folders) {
        const real = resolvedFolder(saved, pc, 'saved');
        const row = rows.get(real);
        if (!offered.has(real) && !row?.startsWith('~')) rows.set(real, named(saved));
    }
    return {
        problem: null,
        games: [...now.games].filter(g => !games.has(g)),
        folders: [...rows.values()],
    };
}
