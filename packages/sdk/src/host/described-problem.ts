import type { PluginManifest } from '../plugin-package/manifest-schema.js';
import { PluginFactsSchema, type SandboxDescription } from '../sandbox-protocol-schema.js';

/* Why a plugin's description of itself is refused, or null: what its code says against what its
 * manifest declares, then its facts against their limits (GAMECODE-05). A refusal is a sentence in
 * the core's own words: nothing the plugin wrote is in it. */
export function describedProblem(manifest: PluginManifest, d: SandboxDescription): string | null {
    if (d.id !== manifest.id) return `its code says it is ${d.id}`;
    const games = new Set(manifest.games.map(g => g.id));
    const stray = [...d.sources.map(s => s.gameId), ...d.packs.map(p => p.id)].filter(
        id => !games.has(id),
    );
    if (stray.length)
        return `its code covers games its manifest doesn't list (${stray.join(', ')})`;
    return undeclaredBuilds(manifest, d.sources) ?? factsProblem(d.sources);
}

/* The facts' own checks run here, at the load, so a failing one refuses the plugin like the others
 * and `module()` never meets one. The issue's path is schema keys and indexes, never plugin text. */
export function factsProblem(sources: unknown): string | null {
    const parsed = PluginFactsSchema.safeParse(sources);
    if (parsed.success) return null;
    const at = parsed.error.issues[0]?.path.join('.');
    return at
        ? `its facts are over their limits or malformed (at ${at})`
        : 'its facts are over their limits: too many games, or too many sources for a game';
}

/* The builds a source matches are what the player consented to read (SETTINGS-47): a game its
 * live code reads must list its builds, and a source may match only builds its game lists. No
 * contract exempts a game: no plugin gets carte blanche access. */
export function undeclaredBuilds(
    manifest: PluginManifest,
    sources: ReadonlyArray<{
        gameId: string;
        supportedBuildIds: ReadonlyArray<readonly [string, unknown]>;
    }>,
): string | null {
    const declared = new Map(manifest.games.map(g => [g.id, g.builds] as const));
    const unlisted = [...new Set(sources.map(s => s.gameId))].filter(
        id => declared.get(id) === undefined,
    );
    if (unlisted.length)
        return `its code reads games whose builds its manifest doesn't list (${unlisted.join(', ')}): a game it reads must list them`;
    const undeclared = sources.flatMap(s => {
        const builds = new Set((declared.get(s.gameId) ?? []).map(b => b.id));
        return s.supportedBuildIds
            .filter(([id]) => !builds.has(id))
            .map(([id]) => `${s.gameId} ${id}`);
    });
    return undeclared.length
        ? `its code reads builds its manifest doesn't list (${undeclared.join(', ')})`
        : null;
}
