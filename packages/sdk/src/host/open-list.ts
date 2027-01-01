import fs from 'node:fs';
import path from 'node:path';
import {
    compareWithFullCount,
    countFullList,
    fightsByChanceProblems,
    isHeldToFullList,
    leftOutLines,
    openList,
    openListLines,
    parseSupportFile,
    type GamePack,
    type SupportFile,
} from '../index.js';
import { findBuiltGame, mapsDirProblem } from './built-game.js';
import { inspectPlugin, readPluginManifest } from './inspect.js';
import { loadQuickJs } from './quickjs-guest.js';

/*
 * `mabel-plugin open-list <gamesDir> --built <builtDir> [--maps <dir>] [--game <id>]`: what each game
 * doesn't have yet, by name, and what its `yes`es still lack (docs/specs/game-support.md, SUPPORT-52,
 * SUPPORT-55).
 */

export interface OpenListOptions {
    /** the folder of the games' folders, each with its `support.json` */
    gamesDir: string;
    builtDir: string;
    /** a folder of built maps, one folder a game (`local-assets`); without it only the pack is counted */
    mapsDir?: string | undefined;
    game?: string | undefined;
    /** name every missing thing, not the first ten of each */
    isWhole?: boolean | undefined;
    coreVersion?: string | undefined;
    log: (line: string) => void;
    now?: () => number;
}

/** `isTooHigh`: a record marks something higher than the code finds, and the lines say which */
export type OpenListResult = { lines: string[]; isTooHigh: boolean } | { problem: string };

function recordOf(gamesDir: string, gameId: string): SupportFile | undefined {
    const own = path.join(gamesDir, gameId, 'support.json');
    /* a one-game plugin keeps its record in the folder itself */
    const file = fs.existsSync(own) ? own : path.join(gamesDir, 'support.json');
    if (!fs.existsSync(file)) return undefined;
    const record = parseSupportFile(fs.readFileSync(file, 'utf8'));
    return record.gameId === gameId ? record : undefined;
}

function linesFor(pack: GamePack, { gamesDir, mapsDir, isWhole }: OpenListOptions) {
    const { catalogue, theme } = pack;
    const built =
        mapsDir === undefined ? undefined : findBuiltGame(mapsDir, { gameId: pack.id, catalogue });
    const record = recordOf(gamesDir, pack.id);
    const found = countFullList({ catalogue, theme, built });
    const list = openList(record ?? { features: {} }, found, { hasMaps: built !== undefined });
    const answered = record ?? { features: {}, notInGameReasons: {} };
    const { problems, notes } = compareWithFullCount(answered, found, id =>
        isHeldToFullList(id, record?.featureList),
    );
    const tooHigh = [...problems, ...notes, ...fightsByChanceProblems(answered, built)];
    const leftOut = leftOutLines(answered, found);
    const noMaps =
        mapsDir === undefined
            ? 'No built maps were given (--maps)'
            : 'The --maps folder has no built maps of this game';
    const lines = [
        ...openListLines(record?.displayName ?? pack.title, list, { isWhole }),
        '',
        ...(tooHigh.length > 0
            ? ['Marked higher than the code finds:', ...tooHigh.map(line => `  ${line}`), '']
            : []),
        ...(leftOut.length > 0
            ? ['Left out of a count:', ...leftOut.map(line => `  ${line}`), '']
            : []),
        ...(record ? [] : ['No support.json yet: nothing is answered.']),
        ...(built ? [] : [`${noMaps}, so nothing about pictures and marks is counted.`]),
    ];
    return { lines, isTooHigh: tooHigh.length > 0 };
}

/** The open list of one game, or of each game the plugin has. */
export async function openLists(opts: OpenListOptions): Promise<OpenListResult> {
    const noMaps = mapsDirProblem(opts.mapsDir);
    if (noMaps !== undefined) return { problem: noMaps };
    const read = readPluginManifest(opts.builtDir);
    if ('problem' in read) return read;
    const inspected = inspectPlugin(await loadQuickJs(), opts.builtDir, read.manifest, {
        coreVersion: opts.coreVersion ?? read.manifest.testedWith[0] ?? '0.0.0',
        log: opts.log,
        ...(opts.now ? { now: opts.now } : {}),
    });
    if (typeof inspected === 'string') return { problem: inspected };
    try {
        const { game } = opts;
        const packs = inspected.live.packs.filter(p => game === undefined || p.id === game);
        if (packs.length === 0) return { problem: `the plugin has no game "${game}"` };
        const games = packs.map(pack => linesFor(pack, opts));
        return {
            lines: games.flatMap(g => g.lines),
            isTooHigh: games.some(g => g.isTooHigh),
        };
    } finally {
        inspected.dispose();
    }
}
