import type { PinCategorySchema } from '../catalogue/pin-categories-schema.js';
import { guard } from '../guard.js';
import { PackDataSchema } from '../pack/pack-schema.js';
import { liveFileFor } from '../plugin-package/live-file.js';
import { PluginManifestSchema } from '../plugin-package/manifest-schema.js';
import { SourceFactsShape } from '../sandbox-protocol-schema.js';
import { loadWasm } from './load-wasm.js';
import { PluginSandbox, loadQuickJs } from './live-sandbox.js';
import { OPEN_GAME_MEMORY_BYTES, openedGameProblem } from './open-game.js';
import { pinnedFile, textOf } from './pinned-file.js';

/*
 * What `mabel-plugin build` writes into a plugin by game's manifest (GAMECODE-34): each game's
 * file is run in a sandbox as the core opens it, and the facts it describes (its sources and its
 * pack's pin categories) become that game's `live`. The core compares the same facts when it
 * opens the game (GAMECODE-11), so a build that writes them from the file can't be refused for
 * them.
 */

/** A game's `live` without its file and hash: the facts the core needs before it runs the file. */
export interface LiveFacts {
    sources: ReturnType<typeof SourceFactsShape.parse>[];
    pinCategories: ReturnType<typeof PinCategorySchema.parse>[];
}

/**
 * Runs each game's file of a built folder and returns its facts, by game id. `manifest` is the
 * built manifest with each game's `live` holding its file and hash, and any facts (they are
 * replaced). Throws, naming the game, when the manifest isn't a valid plugin by game or a file
 * describes anything but its own game.
 */
export async function describeBuiltGames(
    dir: string,
    manifest: unknown,
): Promise<Record<string, LiveFacts>> {
    const parsed = PluginManifestSchema.parse(manifest);
    const wasm = loadWasm(dir, parsed);
    guard(typeof wasm !== 'string', typeof wasm === 'string' ? wasm : '');
    const quickJs = await loadQuickJs();
    const found: Record<string, LiveFacts> = {};
    for (const game of parsed.games) {
        const bytes = pinnedFile(dir, liveFileFor(parsed, game.id));
        guard(typeof bytes !== 'string', `${game.id}: ${String(bytes)}`);
        const sandbox = new PluginSandbox(quickJs, textOf(bytes), parsed.id, {
            log: () => undefined,
            wasm,
            game: game.id,
            memoryBytes: OPEN_GAME_MEMORY_BYTES,
        });
        try {
            const description = sandbox.describe();
            const [only] = description.packs;
            /* what a plugin wrote never reaches the build's output: a fixed sentence led by the game */
            const sources = description.sources.map(s => SourceFactsShape.safeParse(s));
            const pack = only === undefined ? undefined : PackDataSchema.safeParse(only);
            guard(
                sources.every(s => s.success),
                `${game.id}: a source it describes is not one the core accepts`,
            );
            guard(
                pack === undefined || pack.success,
                `${game.id}: the pack it describes is not one the core accepts`,
            );
            const facts: LiveFacts = {
                sources: sources.flatMap(s => (s.success ? [s.data] : [])),
                pinCategories: pack?.success ? (pack.data.catalogue.pinCategories ?? []) : [],
            };
            /* the core's own check of an opened game, against a manifest holding these facts */
            const held = PluginManifestSchema.safeParse({
                ...(typeof manifest === 'object' ? manifest : {}),
                games: parsed.games.map(g =>
                    g.id === game.id && g.live ? { ...g, live: { ...g.live, ...facts } } : g,
                ),
            });
            /* the messages are the core's own refinements' words, with no plugin text in them (ids are restricted) */
            guard(
                held.success,
                () => `${game.id}: ${held.error?.issues.map(i => i.message).join('; ')}`,
            );
            const problem = openedGameProblem(held.data, game.id, description);
            guard(problem === null, problem ?? '');
            found[game.id] = facts;
        } finally {
            sandbox.dispose();
        }
    }
    return found;
}
