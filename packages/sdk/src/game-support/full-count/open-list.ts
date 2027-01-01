import {
    findFullFeature,
    FULL_FEATURE_LIST,
    FULL_GROUP_LABEL,
    FULL_GROUPS,
} from '../full-list/full-list.js';
import type { FullFeatureDef } from '../full-list/feature-def.js';
import {
    countText,
    markForCount,
    NAMES_ASKED,
    type RecordedCount,
} from '../support-count-schema.js';
import type { SupportFile } from '../support-file.js';
import { recordedCount } from './count-full.js';
import type { FoundCount, FoundCounts } from './count-input.js';
import { COUNTED_WITH_MAPS } from './counted-ids.js';

/*
 * What a game doesn't have yet, one feature at a time and by name: where whoever fleshes out a game
 * starts (docs/specs/game-support.md, SUPPORT-52), and what its `yes`es still lack (SUPPORT-55).
 */

export interface OpenFeature {
    def: FullFeatureDef;
    state: 'yes' | 'partial' | 'no' | 'not answered';
    /** the record's note, or what to do about it */
    remarks: string[];
    count?: RecordedCount | undefined;
}

/** The three parts of the list. */
export interface OpenList {
    open: OpenFeature[];
    /** marked `yes`, with something known to be missing */
    yesWithGaps: OpenFeature[];
    /** marked `yes` with no count, or with no total; the remarks say what would settle it */
    yesUncounted: OpenFeature[];
}

type Record66Or97 = Pick<SupportFile, 'features'>;

/* the count the code finds, else the one the record gives */
function countOf(
    def: FullFeatureDef,
    found: FoundCount | undefined,
    recorded: RecordedCount | undefined,
): RecordedCount | undefined {
    if (found === undefined || (found.listed === 0 && recorded === undefined)) return recorded;
    const count = recordedCount(def, found, recorded);
    const isGames = def.count.kind === 'share' && def.count.total === 'game';
    /* names beside another number are of another day, and the numbers' difference is told already */
    if (!isGames || recorded?.have !== count.have) return count;
    /* the code names only what Mabel lists: what the game has and Mabel doesn't, the record names */
    const missing = [...new Set([...(count.missing ?? []), ...(recorded.missing ?? [])])];
    return missing.length > 0 ? { ...count, missing } : count;
}

/* what an unanswered feature's entry can say, from what the code finds */
const answerFrom = (def: FullFeatureDef, count: RecordedCount): string => {
    return `can be answered "${markFor(def, count)}"`;
};

const markFor = (def: FullFeatureDef, count: RecordedCount): string => {
    if (def.count.kind !== 'there') return markForCount(def, count);
    return count.have > 0 ? 'yes' : 'no';
};

/* a gap that is part of another: it is filled with that one */
function comesWithRemark(
    { comesWith: whole }: FullFeatureDef,
    features: Record66Or97['features'],
): string[] {
    return whole !== undefined && features[whole]?.state === 'no'
        ? [`comes with the first of ${findFullFeature(whole)?.label ?? whole}`]
        : [];
}

function remarksOn(
    def: FullFeatureDef,
    count: RecordedCount | undefined,
    { features }: Record66Or97,
): string[] {
    const entry = features[def.id];
    const isShareOfGame = def.count.kind === 'share' && def.count.total === 'game';
    return [
        ...(entry?.note === undefined ? [] : [entry.note]),
        ...(entry?.state === 'yes' ? [] : comesWithRemark(def, features)),
        ...(isShareOfGame && count?.of === undefined
            ? ["the game's total isn't known: find it, and say where it is from"]
            : []),
        ...(entry === undefined && count !== undefined ? [answerFrom(def, count)] : []),
    ];
}

/** Every feature that isn't a `yes` or `na`, in the list's order; the app's own are never open. */
export function openFeatures(file: Record66Or97, found: FoundCounts = {}): OpenFeature[] {
    return FULL_FEATURE_LIST.flatMap((def: FullFeatureDef): OpenFeature[] => {
        const entry = file.features[def.id];
        const state = entry?.state ?? 'not answered';
        if (def.count.kind === 'app' || state === 'yes' || state === 'na') return [];
        const count = countOf(def, found[def.id], entry?.count);
        return [{ def, state, count, remarks: remarksOn(def, count, file) }];
    });
}

/* a name is enough: a record's total can be below what Mabel lists */
const isKnownMissing = ({ have, of, missing = [] }: RecordedCount): boolean =>
    missing.length > 0 || (of !== undefined && have < of);

interface CountedBy {
    found: FoundCount | undefined;
    hasMaps: boolean;
}

/* what would settle a `yes` with no count or no total */
function settledBy(
    def: FullFeatureDef,
    count: RecordedCount | undefined,
    { found, hasMaps }: CountedBy,
): string[] {
    const ways: string[] = [];
    if (count !== undefined) ways.push(`Mabel has ${count.have}`);
    else if (found !== undefined) ways.push('Mabel lists none');
    else if (COUNTED_WITH_MAPS.includes(def.id))
        ways.push(
            hasMaps
                ? "the built maps don't settle it: count it by hand"
                : '--maps counts it from the built maps',
        );
    /* anything else no code counts, and the part's own lines say what to do */
    if (def.count.kind === 'share' && def.count.total === 'game')
        ways.push("find the game's own total");
    return ways;
}

/** What a game lacks, part by part: a `yes` on a share starts at 80%, so it is in one of the last two
 * until it is known to have all. `hasMaps`: `found` was counted with the game's built maps. */
export function openList(
    file: Record66Or97,
    found: FoundCounts = {},
    { hasMaps = false }: { hasMaps?: boolean } = {},
): OpenList {
    const list: OpenList = { open: openFeatures(file, found), yesWithGaps: [], yesUncounted: [] };
    for (const def of FULL_FEATURE_LIST) {
        const entry = file.features[def.id];
        if (def.count.kind !== 'share' || entry?.state !== 'yes') continue;
        const count = countOf(def, found[def.id], entry.count);
        if (count !== undefined && isKnownMissing(count)) {
            const remarks = remarksOn(def, count, file);
            list.yesWithGaps.push({ def, state: 'yes', count, remarks });
        } else if (count?.of === undefined) {
            const remarks = settledBy(def, count, { found: found[def.id], hasMaps });
            list.yesUncounted.push({ def, state: 'yes', count, remarks });
        }
        /* else it has all of a known total, and there is nothing to do */
    }
    return list;
}

/** What the counts leave out of their whole, whatever the record answers: a `yes` is of the rest. */
export function leftOutLines({ features }: Record66Or97, found: FoundCounts): string[] {
    return FULL_FEATURE_LIST.flatMap(({ id, count }: FullFeatureDef) => {
        const leftOut = found[id]?.leftOut;
        if (leftOut === undefined || count.kind !== 'share' || count.leavesOut === undefined)
            return [];
        return [
            `${id} (${features[id]?.state ?? 'not answered'}) leaves out ${leftOut} ${count.leavesOut}`,
        ];
    });
}

/* the missing ones by name, and how many more there are, named or not; nothing when none is */
function missingLines({ have, of, missing = [] }: RecordedCount, isWhole: boolean): string[] {
    const shown = isWhole ? missing : missing.slice(0, NAMES_ASKED);
    const unshown = missing.length - shown.length;
    const unnamed = Math.max(0, (of ?? have) - have - missing.length);
    const parts = [
        ...shown,
        ...(unshown > 0 ? [`and ${unshown} more (--all names them)`] : []),
        ...(unnamed > 0 ? [`and ${unnamed} more that nothing names`] : []),
    ];
    return parts.length === 0 ? [] : [`      missing: ${parts.join('; ').replace(/^and /, '')}`];
}

function featureLines({ def, state, count, remarks }: OpenFeature, isWhole: boolean): string[] {
    const counted = def.count.kind === 'there' ? undefined : count;
    const leavesOut = def.count.kind === 'share' ? def.count.leavesOut : undefined;
    const said = counted === undefined ? '' : `, ${countText(counted)}`;
    return [
        `  ${def.label} (${def.id}): ${state}${said}`,
        `      ${def.says}`,
        ...(counted === undefined ? [] : missingLines(counted, isWhole)),
        ...(counted?.leftOut !== undefined && leavesOut !== undefined
            ? [`      left out: ${counted.leftOut} ${leavesOut}`]
            : []),
        ...remarks.map(remark => `      ${remark}`),
    ];
}

/* what each part means, for whoever reads the list first */
const OPEN_MEANS =
    'Open: a player gets none of it ("no") or only some ("partial"), or support.json doesn\'t answer it yet.';
const GAPS_MEAN =
    'Marked done, for a "yes" needs only 80% of its things. This is what a player still misses:';
const UNCOUNTED_MEAN = [
    'Marked done, and nothing says how many of how many, so some may be missing with nobody knowing.',
    'Count each one and give its entry in support.json a `count`.',
];

/* a `yes` with no count or no total, in one line: what it is, and what would settle it */
const uncountedLine = ({ def, remarks }: OpenFeature): string =>
    `  ${def.label} (${def.id})${remarks.length > 0 ? `: ${remarks.join('; ')}` : ''}`;

const areOrIs = (count: number): string => `${count} more ${count === 1 ? 'is' : 'are'}`;

/** The list as lines to print; `isWhole` names every missing thing, not the first ten. */
export function openListLines(
    title: string,
    { open, yesWithGaps, yesUncounted }: OpenList,
    { isWhole = false }: { isWhole?: boolean } = {},
): string[] {
    const lines = [
        `${title}: ${open.length} of ${FULL_FEATURE_LIST.length} features are open, ` +
            `${areOrIs(yesWithGaps.length)} yes with something missing, ${areOrIs(yesUncounted.length)} yes with no count or no total`,
        ...(open.length > 0 ? [OPEN_MEANS] : []),
    ];
    for (const group of FULL_GROUPS) {
        const inGroup = open.filter(feature => feature.def.group === group);
        if (inGroup.length === 0) continue;
        lines.push('', `${FULL_GROUP_LABEL[group]} (${inGroup.length})`);
        /* spread-ok: a few lines for each of the list's 97 features */
        lines.push(...inGroup.flatMap(feature => featureLines(feature, isWhole)));
    }
    if (yesWithGaps.length > 0) {
        lines.push('', `Yes, with something missing (${yesWithGaps.length})`, GAPS_MEAN);
        /* spread-ok: a few lines for each of the list's 97 features */
        lines.push(...yesWithGaps.flatMap(feature => featureLines(feature, isWhole)));
    }
    if (yesUncounted.length > 0) {
        /* spread-ok: a line for each of the list's 97 features */
        lines.push(
            '',
            `Yes, with no count or no total (${yesUncounted.length})`,
            ...UNCOUNTED_MEAN,
        );
        /* spread-ok: as above */
        lines.push(...yesUncounted.map(uncountedLine));
    }
    return lines;
}
