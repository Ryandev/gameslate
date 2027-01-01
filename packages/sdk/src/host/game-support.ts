import fs from 'node:fs';
import path from 'node:path';
import {
    checkSupportAgainstCode,
    checkSupportBody,
    countedMarksOf,
    parseGameSupportReadme,
    spliceSupportTable,
    type GameSupport,
    type SupportCodeContext,
} from '../game-support/game-support.js';
import {
    checkSupportFileExtras,
    parseSupportFile,
    supportFromFile,
    type SupportFile,
} from '../game-support/support-file.js';
import {
    GAME_SUPPORT_END,
    GAME_SUPPORT_START,
    spliceGameSupportBlock,
    splitSupportFrontmatter,
} from '../game-support/support-render.js';
import { compareWithCount } from '../game-support/support-counted.js';
import {
    compareWithFullCount,
    countFullList,
    uncheckedMarks,
} from '../game-support/full-count/count-full.js';
import { isHeldToFullList } from '../game-support/full-list/full-list.js';
import { isSafeGameId } from '../game-support/support-text.js';
import { findBuiltGame } from './built-game.js';
import { inspectPlugin, readPluginManifest, type InspectedPlugin } from './inspect.js';
import { loadQuickJs } from './quickjs-guest.js';
import { readRegistryManifest } from './plugin-registry.js';

export interface LoadedSupportEntry {
    gameId: string;
    /** the game's README */
    filePath: string;
    readmeRelPath: string;
    support: GameSupport;
    /** where the record came from: its own file, or the YAML at the top of the README */
    source: 'support.json' | 'readme';
}

export interface VerifySupportOptions {
    /** Directory holding `<gameId>/README.md` subfolders (or `README.md` for a single-game folder). */
    gamesDir: string;
    /** Top-level README containing `<!-- mabel:support-table:start/end -->` markers. */
    topReadmePath: string;
    /** Optional gameIds expected (e.g. from `manifest.games`); defaults to subfolders with README.md. */
    expectedGameIds?: readonly string[];
    /** Optional code contexts keyed by gameId to cross-check frontmatter against live code. */
    codeByGame?: ReadonlyMap<string, SupportCodeContext>;
    /** A folder of built maps, one folder a game: the marks they show are checked too, and one higher
     * than the code finds fails, whichever list the record answers (SUPPORT-51). */
    mapsDir?: string | undefined;
    /** Today as YYYY-MM-DD, for a playthrough dated in the future (SUPPORT-13); the day the
     * command runs when not given. */
    today?: string;
    /** When true, writes the updated table to `topReadmePath` instead of failing if out of date. */
    write?: boolean;
}

export interface SupportCheckResult {
    entries: LoadedSupportEntry[];
    problems: string[];
    /** where the record and the code's count differ and the check does not fail yet (#1284 step 2) */
    notes: string[];
    /** the marks nothing was compared with, by name: a line or two per game (SUPPORT-51) */
    unchecked: string[];
    /** one line per game: which of its two possible records the check read */
    reads: string[];
}

const SUPPORT_FILE = 'support.json';

function locate(
    gamesDir: string,
    gameId: string,
    name: string,
    singleFallback: boolean,
): string | null {
    /* an id is a folder name: never a way out of gamesDir (SUPPORT-21) */
    if (!isSafeGameId(gameId)) return null;
    const sub = path.join(gamesDir, gameId, name);
    if (fs.existsSync(sub)) return sub;
    if (singleFallback) {
        const direct = path.join(gamesDir, name);
        if (fs.existsSync(direct)) return direct;
    }
    return null;
}

function discoverGameIds(gamesDir: string): string[] {
    const hasRecord = (dir: string) =>
        fs.existsSync(path.join(dir, 'README.md')) || fs.existsSync(path.join(dir, SUPPORT_FILE));
    const ids = fs
        .readdirSync(gamesDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && hasRecord(path.join(gamesDir, d.name)))
        .map(d => d.name)
        .sort();
    if (ids.length > 0 || !hasRecord(gamesDir)) return ids;
    /* a one-game plugin's record sits in gamesDir itself, so its game is the one it names: without
     * this, `support` with no build found no game and called the table out of date (2026-12-12) */
    const direct = path.join(gamesDir, SUPPORT_FILE);
    if (fs.existsSync(direct)) return [parseSupportFile(fs.readFileSync(direct, 'utf8')).gameId];
    return [
        parseGameSupportReadme(fs.readFileSync(path.join(gamesDir, 'README.md'), 'utf8')).support
            .gameId,
    ];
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

interface LoadedOne {
    entry: LoadedSupportEntry | null;
    problems: string[];
    notes: string[];
    unchecked: string[];
    read: string;
}

/** What a game's record is read from, and where that sits relative to the top README's folder. */
interface Place {
    gameId: string;
    readmePath: string;
    topDir: string;
    ctx: SupportCodeContext | undefined;
    mapsDir: string | undefined;
}

const relTo = (topDir: string, file: string): string =>
    path.relative(topDir, file).split(path.sep).join('/');

function loadFromReadmeYaml(place: Place): LoadedOne {
    const { gameId, readmePath, topDir, ctx } = place;
    const problems: string[] = [];
    const rel = relTo(topDir, readmePath);
    const read = `${gameId}: read the YAML in ${rel}`;
    try {
        const parsed = parseGameSupportReadme(fs.readFileSync(readmePath, 'utf8'));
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
        const entry = {
            gameId,
            filePath: readmePath,
            readmeRelPath: rel,
            support: parsed.support,
            source: 'readme',
        } as const;
        return { entry, problems, notes: [], unchecked: [], read };
    } catch (e) {
        /* Recovered: the problem is reported against this README, and the others are still read. */
        problems.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`);
        return { entry: null, problems, notes: [], unchecked: [], read };
    }
}

/* the README's generated block against the record: out of date is a problem, or rewritten */
function checkReadmeBlock(
    place: Place,
    file: SupportFile,
    readme: string,
    when: { write: boolean; today: string },
): string | undefined {
    const rel = relTo(place.topDir, place.readmePath);
    if (!readme.includes(GAME_SUPPORT_START) || !readme.includes(GAME_SUPPORT_END)) {
        return `${rel}: missing ${GAME_SUPPORT_START} ... ${GAME_SUPPORT_END} markers (mabel-plugin move-support adds the block)`;
    }
    const next = spliceGameSupportBlock(readme, file, when.today);
    if (next === readme) return undefined;
    if (!when.write)
        return `${rel}: support block is out of date (rerun with --write to regenerate)`;
    fs.writeFileSync(place.readmePath, next);
    return undefined;
}

type Compared = Pick<SupportCheckResult, 'problems' | 'notes' | 'unchecked'>;

/* yes from partial, by what the pack shows (SUPPORT-39, SUPPORT-40), then the counts of the full list
 * (SUPPORT-51), those of the built maps with them when a folder of maps is given */
function compareWithCode(
    file: SupportFile,
    ctx: SupportCodeContext,
    mapsDir: string | undefined,
): Compared {
    const { catalogue, theme } = ctx.pack;
    const marks = compareWithCount(file.features, countedMarksOf(ctx));
    const built =
        mapsDir === undefined
            ? undefined
            : findBuiltGame(mapsDir, { gameId: file.gameId, catalogue });
    const found = countFullList({ catalogue, theme, built });
    const counts = compareWithFullCount(file, found, id => isHeldToFullList(id, file.featureList));
    const { needMaps, uncounted } = uncheckedMarks(file, found);
    return {
        problems: [...marks.problems, ...counts.problems, ...(built ? counts.notes : [])],
        notes: [...marks.notes, ...(built ? [] : counts.notes)],
        unchecked: [
            ...(needMaps.length > 0
                ? [`not checked, the built maps that show it are missing: ${needMaps.join(', ')}`]
                : []),
            ...(uncounted.length > 0
                ? [`no code counts these, they stand on what was seen: ${uncounted.join(', ')}`]
                : []),
        ],
    };
}

/* a folder of maps that can't be read is this record's problem, and the others are still checked */
function compareOrSay(...args: Parameters<typeof compareWithCode>): Compared {
    try {
        return compareWithCode(...args);
    } catch (e) {
        /* Recovered: reported as a problem of this record, never passed over. */
        const why = e instanceof Error ? e.message : String(e);
        return { problems: [`the count failed: ${why}`], notes: [], unchecked: [] };
    }
}

function loadFromRecord(
    place: Place,
    recordPath: string,
    write: boolean,
    today: string,
): LoadedOne {
    const { gameId, readmePath, topDir, ctx } = place;
    const recordRel = relTo(topDir, recordPath);
    const readmeRel = relTo(topDir, readmePath);
    const problems: string[] = [];
    let file: SupportFile;
    try {
        file = parseSupportFile(fs.readFileSync(recordPath, 'utf8'));
    } catch (e) {
        /* Recovered: the problem is reported against this file, and the others are still read. */
        problems.push(`${recordRel}: ${e instanceof Error ? e.message : String(e)}`);
        const read = `${gameId}: read ${recordRel}`;
        return { entry: null, problems, notes: [], unchecked: [], read };
    }
    if (file.gameId !== gameId) {
        problems.push(`${recordRel}: gameId "${file.gameId}" != folder "${gameId}"`);
    }
    const readme = fs.readFileSync(readmePath, 'utf8');
    const { yaml, body } = splitSupportFrontmatter(readme);
    for (const p of checkSupportBody(body)) problems.push(`${readmeRel}: ${p}`);
    const support = supportFromFile(file);
    for (const p of [
        ...(ctx ? checkSupportAgainstCode(support, ctx, { record: true }) : []),
        ...checkSupportFileExtras(file, today),
    ]) {
        problems.push(`${recordRel}: ${p}`);
    }
    const compared = ctx
        ? compareOrSay(file, ctx, place.mapsDir)
        : { problems: [], notes: [], unchecked: [] };
    for (const p of compared.problems) problems.push(`${recordRel}: ${p}`);
    const inRecord = (line: string) => `${recordRel}: ${line}`;
    const notes = compared.notes.map(inRecord);
    const unchecked = compared.unchecked.map(inRecord);
    const blockProblem = checkReadmeBlock(place, file, readme, { write, today });
    if (blockProblem !== undefined) problems.push(blockProblem);
    const read =
        yaml === undefined
            ? `${gameId}: read ${recordRel}`
            : `${gameId}: read ${recordRel} (the YAML in ${readmeRel} is ignored)`;
    const entry = {
        gameId,
        filePath: readmePath,
        readmeRelPath: readmeRel,
        support,
        source: 'support.json',
    } as const;
    return { entry, problems, notes, unchecked, read };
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

/** Validates every game's record under `gamesDir` and checks or updates `topReadmePath`. */
export function verifyOrWriteSupportDocs(opts: VerifySupportOptions): SupportCheckResult {
    const topDir = path.dirname(path.resolve(opts.topReadmePath));
    const gameIds = opts.expectedGameIds
        ? [...opts.expectedGameIds]
        : discoverGameIds(opts.gamesDir);
    const singleFallback = gameIds.length === 1;
    const entries: LoadedSupportEntry[] = [];
    const problems: string[] = [];
    const reads: string[] = [];
    const notes: string[] = [];
    const unchecked: string[] = [];

    const today = opts.today ?? new Date().toISOString().slice(0, 10);
    for (const gameId of gameIds) {
        if (!isSafeGameId(gameId)) {
            problems.push(`${gameId}: not a plain folder name (no /, \\ or .., no leading dot)`);
            continue;
        }
        const readmePath = locate(opts.gamesDir, gameId, 'README.md', singleFallback);
        if (!readmePath) {
            problems.push(`${gameId}: missing README.md in ${path.join(opts.gamesDir, gameId)}`);
            continue;
        }
        const ctx = opts.codeByGame?.get(gameId);
        const place = { gameId, readmePath, topDir, ctx, mapsDir: opts.mapsDir };
        const recordPath = locate(opts.gamesDir, gameId, SUPPORT_FILE, singleFallback);
        /* the file wins when both exist: the README's YAML is then only left over */
        const loaded = recordPath
            ? loadFromRecord(place, recordPath, Boolean(opts.write), today)
            : loadFromReadmeYaml(place);
        problems.push(...loaded.problems);
        notes.push(...loaded.notes);
        unchecked.push(...loaded.unchecked);
        reads.push(loaded.read);
        if (loaded.entry) entries.push(loaded.entry);
    }

    if (problems.length === 0) {
        syncSupportTable(opts.topReadmePath, entries, Boolean(opts.write), problems);
    }
    return { entries, problems, notes, unchecked, reads };
}

/**
 * `mabel-plugin support <gamesDir> [--built <dir> [--maps <dir>]]`: every game's record checked, and against
 * the built plugin's code when `builtDir` is given (the games its manifest lists, their packs,
 * builds, capabilities and extractors), then the top README's table checked or rewritten.
 */
export async function checkPluginSupport(opts: {
    gamesDir: string;
    topReadmePath: string;
    builtDir?: string;
    coreVersion?: string;
    mapsDir?: string | undefined;
    write?: boolean;
    log: (line: string) => void;
    /** the clock the sandboxes' budgets are kept by (monotonic by default); a test passes its own */
    now?: () => number;
}): Promise<SupportCheckResult> {
    const docs = { gamesDir: opts.gamesDir, topReadmePath: opts.topReadmePath, write: opts.write };
    const refused = (problem: string): SupportCheckResult => ({
        entries: [],
        problems: [problem],
        notes: [],
        unchecked: [],
        reads: [],
    });
    if (opts.builtDir === undefined) {
        /* the maps are counted beside the pack: alone they would pass for a check that ran */
        if (opts.mapsDir !== undefined) return refused('--maps needs --built: the built plugin');
        return verifyOrWriteSupportDocs(docs);
    }
    const read = readPluginManifest(opts.builtDir);
    if ('problem' in read) return refused(read.problem);
    const inspected = inspectPlugin(await loadQuickJs(), opts.builtDir, read.manifest, {
        coreVersion: opts.coreVersion ?? read.manifest.testedWith[0] ?? '0.0.0',
        log: opts.log,
        ...(opts.now ? { now: opts.now } : {}),
    });
    if (typeof inspected === 'string') return refused(inspected);
    try {
        return verifyOrWriteSupportDocs({
            ...docs,
            mapsDir: opts.mapsDir,
            expectedGameIds: read.manifest.games.map(g => g.id),
            codeByGame: supportContextsFromPlugin(inspected, opts.builtDir),
        });
    } finally {
        inspected.dispose();
    }
}
