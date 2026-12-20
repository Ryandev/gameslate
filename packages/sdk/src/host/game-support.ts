import fs from 'node:fs';
import path from 'node:path';
import {
    checkSupportAgainstCode,
    parseGameSupportReadme,
    spliceSupportTable,
    type GameSupport,
    type SupportCodeContext,
} from '../game-support/game-support.js';
import { inspectPlugin, readPluginManifest, type InspectedPlugin } from './inspect.js';
import { loadQuickJs } from './quickjs-guest.js';
import { readRegistryManifest } from './plugin-registry.js';

export interface LoadedSupportEntry {
    gameId: string;
    filePath: string;
    readmeRelPath: string;
    support: GameSupport;
}

export interface VerifySupportOptions {
    /** Directory holding `<gameId>/README.md` subfolders (or `README.md` for a single-game folder). */
    gamesDir: string;
    /** Top-level README containing `<!-- gameslate:support-table:start/end -->` markers. */
    topReadmePath: string;
    /** Optional gameIds expected (e.g. from `manifest.games`); defaults to subfolders with README.md. */
    expectedGameIds?: readonly string[];
    /** Optional code contexts keyed by gameId to cross-check frontmatter against live code. */
    codeByGame?: ReadonlyMap<string, SupportCodeContext>;
    /** When true, writes the updated table to `topReadmePath` instead of failing if out of date. */
    write?: boolean;
}

function locateGameReadme(
    gamesDir: string,
    gameId: string,
    singleFallback: boolean,
): string | null {
    const sub = path.join(gamesDir, gameId, 'README.md');
    if (fs.existsSync(sub)) return sub;
    if (singleFallback) {
        const direct = path.join(gamesDir, 'README.md');
        if (fs.existsSync(direct)) return direct;
    }
    return null;
}

function discoverGameIds(gamesDir: string): string[] {
    const ids = fs
        .readdirSync(gamesDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && fs.existsSync(path.join(gamesDir, d.name, 'README.md')))
        .map(d => d.name)
        .sort();
    const direct = path.join(gamesDir, 'README.md');
    if (ids.length > 0 || !fs.existsSync(direct)) return ids;
    /* a one-game plugin's README sits in gamesDir itself, so its game is the one it names: without
     * this, `support` with no build found no game and called the table out of date (2026-12-12) */
    return [parseGameSupportReadme(fs.readFileSync(direct, 'utf8')).support.gameId];
}

/** Builds `SupportCodeContext` map from an `InspectedPlugin` that `inspectPlugin` loaded from
 * `builtDir`. */
export function supportContextsFromPlugin(
    inspected: Pick<InspectedPlugin, 'live' | 'assets' | 'registryGames'>,
    builtDir: string,
): Map<string, SupportCodeContext> {
    const assetGames = new Set(inspected.assets?.games ?? []);
    const registryGames = new Set(inspected.registryGames);
    const map = new Map<string, SupportCodeContext>();
    for (const pack of inspected.live.packs) {
        const sources = inspected.live.sources.filter(s => s.gameId === pack.id);
        map.set(pack.id, {
            pack,
            sources,
            hasAssetExtractor: assetGames.has(pack.id),
            ...(registryGames.has(pack.id) && {
                registryLocations: readRegistryManifest(builtDir, pack.id).locations,
            }),
        });
    }
    return map;
}

function loadOneSupportEntry(
    gameId: string,
    filePath: string,
    topDir: string,
    ctx: SupportCodeContext | undefined,
): { entry: LoadedSupportEntry | null; problems: string[] } {
    const problems: string[] = [];
    const rel = path.relative(topDir, filePath).split(path.sep).join('/');
    try {
        const parsed = parseGameSupportReadme(fs.readFileSync(filePath, 'utf8'));
        if (parsed.support.gameId !== gameId) {
            problems.push(
                `${rel}: frontmatter gameId "${parsed.support.gameId}" != folder "${gameId}"`,
            );
        }
        for (const p of parsed.problems) problems.push(`${rel}: ${p}`);
        if (ctx) {
            for (const p of checkSupportAgainstCode(parsed.support, ctx))
                problems.push(`${rel}: ${p}`);
        }
        return {
            entry: { gameId, filePath, readmeRelPath: rel, support: parsed.support },
            problems,
        };
    } catch (e) {
        /* Recovered: the problem is reported against this README, and the others are still read. */
        problems.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`);
        return { entry: null, problems };
    }
}

function syncSupportTable(
    topReadmePath: string,
    entries: readonly LoadedSupportEntry[],
    write: boolean,
    problems: string[],
): void {
    const current = fs.readFileSync(topReadmePath, 'utf8');
    try {
        const next = spliceSupportTable(current, entries);
        if (next === current) return;
        if (write) {
            fs.writeFileSync(topReadmePath, next);
        } else {
            problems.push(
                `${path.basename(topReadmePath)}: support table is out of date (rerun with --write to regenerate)`,
            );
        }
    } catch (e) {
        /* Recovered: reported as a problem with the top README, not thrown. */
        problems.push(
            `${path.basename(topReadmePath)}: ${e instanceof Error ? e.message : String(e)}`,
        );
    }
}

/** Validates every per-game README under `gamesDir` and checks or updates `topReadmePath`. */
export function verifyOrWriteSupportDocs(opts: VerifySupportOptions): {
    entries: LoadedSupportEntry[];
    problems: string[];
} {
    const topDir = path.dirname(path.resolve(opts.topReadmePath));
    const gameIds = opts.expectedGameIds
        ? [...opts.expectedGameIds]
        : discoverGameIds(opts.gamesDir);
    const singleFallback = gameIds.length === 1;
    const entries: LoadedSupportEntry[] = [];
    const problems: string[] = [];

    for (const gameId of gameIds) {
        const filePath = locateGameReadme(opts.gamesDir, gameId, singleFallback);
        if (!filePath) {
            problems.push(`${gameId}: missing README.md in ${path.join(opts.gamesDir, gameId)}`);
            continue;
        }
        const loaded = loadOneSupportEntry(gameId, filePath, topDir, opts.codeByGame?.get(gameId));
        problems.push(...loaded.problems);
        if (loaded.entry) entries.push(loaded.entry);
    }

    if (problems.length === 0) {
        syncSupportTable(opts.topReadmePath, entries, Boolean(opts.write), problems);
    }
    return { entries, problems };
}

/**
 * `gameslate-plugin support <gamesDir> [--built <dir>]`: every per-game README checked, and against
 * the built plugin's code when `builtDir` is given (the games its manifest lists, their packs,
 * builds, capabilities and extractors), then the top README's table checked or rewritten.
 */
export async function checkPluginSupport(opts: {
    gamesDir: string;
    topReadmePath: string;
    builtDir?: string;
    coreVersion?: string;
    write?: boolean;
    log: (line: string) => void;
    /** the clock the sandboxes' budgets are kept by (monotonic by default); a test passes its own */
    now?: () => number;
}): Promise<{ entries: LoadedSupportEntry[]; problems: string[] }> {
    const docs = { gamesDir: opts.gamesDir, topReadmePath: opts.topReadmePath, write: opts.write };
    if (opts.builtDir === undefined) return verifyOrWriteSupportDocs(docs);
    const read = readPluginManifest(opts.builtDir);
    if ('problem' in read) return { entries: [], problems: [read.problem] };
    const inspected = inspectPlugin(await loadQuickJs(), opts.builtDir, read.manifest, {
        coreVersion: opts.coreVersion ?? read.manifest.testedWith[0] ?? '0.0.0',
        log: opts.log,
        ...(opts.now ? { now: opts.now } : {}),
    });
    if (typeof inspected === 'string') return { entries: [], problems: [inspected] };
    try {
        return verifyOrWriteSupportDocs({
            ...docs,
            expectedGameIds: read.manifest.games.map(g => g.id),
            codeByGame: supportContextsFromPlugin(inspected, opts.builtDir),
        });
    } finally {
        inspected.dispose();
    }
}
