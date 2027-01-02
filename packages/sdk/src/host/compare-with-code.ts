import { countedMarksOf, type SupportCodeContext } from '../game-support/game-support.js';
import {
    compareWithFullCount,
    countFullList,
    fightsByChanceProblems,
    isNoBesidePlayer,
    straightLineProblems,
    uncheckedMarks,
} from '../game-support/full-count/count-full.js';
import { leftOutLines } from '../game-support/full-count/open-list.js';
import { isHeldToFullList } from '../game-support/full-list/full-list.js';
import { compareWithCount } from '../game-support/support-counted.js';
import type { SupportFile } from '../game-support/support-file.js';
import { findBuiltGame } from './built-game.js';

/* A game's record against its pack and its built maps (docs/specs/game-support.md, SUPPORT-51). */

export interface Compared {
    problems: string[];
    notes: string[];
    unchecked: string[];
}

/** yes from partial, by what the pack shows (SUPPORT-39, SUPPORT-40), then the counts of the full list
 * (SUPPORT-51), those of the built maps with them when a folder of maps is given */
export function compareWithCode(
    file: SupportFile,
    ctx: SupportCodeContext,
    mapsDir: string | undefined,
): Compared {
    const { catalogue, theme } = ctx.pack;
    const counted = countedMarksOf(ctx);
    const isFull = file.featureList !== undefined;
    const marks = compareWithCount(file.features, counted, () => isFull);
    const built =
        mapsDir === undefined
            ? undefined
            : findBuiltGame(mapsDir, { gameId: file.gameId, catalogue });
    const found = countFullList({ catalogue, theme, built });
    const counts = compareWithFullCount(file, found, id => isHeldToFullList(id, file.featureList));
    const open = uncheckedMarks(file, found, Object.keys(counted));
    /* a pin decides it, and only the built maps hold pins (SUPPORT-62) */
    const isRoutesOpen = !built && isNoBesidePlayer(file);
    const needMaps = isRoutesOpen ? [...open.needMaps, 'map.routes'] : open.needMaps;
    const { uncounted } = open;
    /* with maps too, when what would settle it is written in the pack's own words */
    const whyNot = built
        ? 'the built maps do not settle it'
        : 'the built maps that show it are missing';
    return {
        problems: [
            ...marks.problems,
            ...counts.problems,
            ...(built ? counts.notes : []),
            ...fightsByChanceProblems(file, built),
            ...straightLineProblems(file, built),
        ],
        notes: [...marks.notes, ...(built ? [] : counts.notes)],
        unchecked: [
            ...(needMaps.length > 0 ? [`not checked, ${whyNot}: ${needMaps.join(', ')}`] : []),
            ...(uncounted.length > 0
                ? [`no code counts these, they stand on what was seen: ${uncounted.join(', ')}`]
                : []),
            ...leftOutLines(file, found),
        ],
    };
}

/** The same, where a folder of maps that can't be read is this record's problem, and the others are
 * still checked. */
export function compareOrSay(...args: Parameters<typeof compareWithCode>): Compared {
    try {
        return compareWithCode(...args);
    } catch (error) {
        /* Recovered: reported as a problem of this record, never passed over. */
        const why = error instanceof Error ? error.message : String(error);
        return { problems: [`the count failed: ${why}`], notes: [], unchecked: [] };
    }
}
