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

/*
 * What a game doesn't have yet, one feature at a time and by name: where whoever fleshes out a game
 * starts (docs/specs/game-support.md, SUPPORT-52).
 */

export interface OpenFeature {
    def: FullFeatureDef;
    state: 'partial' | 'no' | 'not answered';
    /** the record's note, or what to do about it */
    remarks: string[];
    count?: RecordedCount | undefined;
}

type Record66Or97 = Pick<SupportFile, 'features'>;

/* the count the code finds, else the one the record gives */
const countOf = (
    def: FullFeatureDef,
    found: FoundCount | undefined,
    recorded: RecordedCount | undefined,
): RecordedCount | undefined =>
    found === undefined || (found.listed === 0 && recorded === undefined)
        ? recorded
        : recordedCount(def, found, recorded);

/* what an unanswered feature's entry can say, from what the code finds */
const answerFrom = (def: FullFeatureDef, count: RecordedCount): string => {
    const isThere = def.count.kind === 'there';
    const mark = isThere ? (count.have > 0 ? 'yes' : 'no') : markForCount(def, count);
    return `can be answered "${mark}"`;
};

function remarksOn(
    def: FullFeatureDef,
    count: RecordedCount | undefined,
    { features }: Record66Or97,
): string[] {
    const entry = features[def.id];
    const whole = def.comesWith;
    const isShareOfGame = def.count.kind === 'share' && def.count.total === 'game';
    return [
        ...(entry?.note === undefined ? [] : [entry.note]),
        ...(whole !== undefined && features[whole]?.state === 'no'
            ? [`comes with the first of ${findFullFeature(whole)?.label ?? whole}`]
            : []),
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

function namesText(missing: readonly string[], isWhole: boolean): string {
    const shown = isWhole ? missing : missing.slice(0, NAMES_ASKED);
    const rest = missing.length - shown.length;
    return `missing: ${shown.join('; ')}${rest > 0 ? `; and ${rest} more` : ''}`;
}

function featureLines({ def, state, count, remarks }: OpenFeature, isWhole: boolean): string[] {
    const counted = def.count.kind === 'there' ? undefined : count;
    const leavesOut = def.count.kind === 'share' ? def.count.leavesOut : undefined;
    const said = counted === undefined ? '' : `, ${countText(counted)}`;
    return [
        `  ${def.label} (${def.id}): ${state}${said}`,
        `      ${def.says}`,
        ...(counted?.missing ? [`      ${namesText(counted.missing, isWhole)}`] : []),
        ...(counted?.leftOut !== undefined && leavesOut !== undefined
            ? [`      left out: ${counted.leftOut} ${leavesOut}`]
            : []),
        ...remarks.map(remark => `      ${remark}`),
    ];
}

/** The open list as lines to print; `isWhole` names every missing thing, not the first ten. */
export function openListLines(
    title: string,
    open: readonly OpenFeature[],
    { isWhole = false }: { isWhole?: boolean } = {},
): string[] {
    const lines = [`${title}: ${open.length} of ${FULL_FEATURE_LIST.length} features are open`];
    for (const group of FULL_GROUPS) {
        const inGroup = open.filter(o => o.def.group === group);
        if (inGroup.length === 0) continue;
        lines.push('', `${FULL_GROUP_LABEL[group]} (${inGroup.length})`);
        /* spread-ok: a few lines for each of the list's 97 features */
        lines.push(...inGroup.flatMap(o => featureLines(o, isWhole)));
    }
    return lines;
}
