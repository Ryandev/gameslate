import {
    featureEntries,
    FEATURE_GROUPS,
    GROUP_LABEL,
    type FeatureEntry,
    type FeatureGroup,
    type FeatureValue,
    type MapSubgroup,
} from './support-features.js';
import type { SupportFile } from './support-file-schema.js';

/*
 * A game's stars, worked out from its feature list and never typed in (the maintainer, 2026-12-26;
 * docs/specs/game-support.md, SUPPORT-11 to SUPPORT-16). One function for the site, the README
 * table and the gap table. Every number the lead may tune is a named constant here.
 */

/** How much of the score each group is worth, out of 100 (units: percentage points). */
export const GROUP_WEIGHT_PERCENT: Record<FeatureGroup, number> = {
    map: 50,
    items: 15,
    missions: 15,
    ref: 15,
    chat: 5,
};

/** A feature's share of its group: yes is whole, partial a half, no nothing. */
export const FEATURE_SHARE: Record<Exclude<FeatureValue, 'na'>, number> = {
    yes: 1,
    partial: 0.5,
    no: 0,
};

/** The score (percent) a game needs for each star count, highest first. Anything above 0 below
 * the last is half a star. */
export const STAR_CUTOFFS_PERCENT: readonly { minPercent: number; stars: number }[] = [
    { minPercent: 95, stars: 5 },
    { minPercent: 88, stars: 4.5 },
    { minPercent: 78, stars: 4 },
    { minPercent: 68, stars: 3.5 },
    { minPercent: 56, stars: 3 },
    { minPercent: 45, stars: 2.5 },
    { minPercent: 34, stars: 2 },
    { minPercent: 23, stars: 1.5 },
    { minPercent: 12, stars: 1 },
];

export const MIN_STARS_ABOVE_ZERO = 0.5;
/** Where a game stops with no playthrough on record, whatever its score. */
export const STARS_WITHOUT_PLAYTHROUGH = 4.5;
const FULL_STARS = 5;

/* a float sum (50 * 12 / 13 ...) lands a hair under the whole it is, so a score at a cut-off is
 * rounded to this many decimals before it is compared */
const PERCENT_DECIMALS = 9;

export interface SupportStars {
    stars: number;
    /** the score, 0 to 100, not rounded (the popup rounds it down) */
    percent: number;
    /** the features that are not `yes`, by name: what the popup lists after "Not yet" */
    missing: string[];
    /** each feature left out of the score, with the record's reason (the gap table lists them) */
    notInGame: { name: string; reason: string }[];
    /** the score earns 5 stars but the record has no playthrough, so it stops at 4.5 */
    needsPlaythrough: boolean;
}

/** The stars a score earns; `hasPlaythrough` lifts the 4.5 limit. */
export function starsForPercent(percent: number, hasPlaythrough: boolean): number {
    const cut = STAR_CUTOFFS_PERCENT.find(c => percent >= c.minPercent);
    const earned = cut?.stars ?? (percent > 0 ? MIN_STARS_ABOVE_ZERO : 0);
    return hasPlaythrough || earned < FULL_STARS ? earned : STARS_WITHOUT_PLAYTHROUGH;
}

/** One feature's mark, and the group whose points it shares. */
export interface ScoredMark {
    group: FeatureGroup;
    state: FeatureValue;
}

/** The points earned over the points of the features the game has: `na` leaves the total and
 * nothing is scaled up to fill its group (SUPPORT-11). `marks` is a whole list, `na` included: a
 * group's weight is shared among all of its features there. */
export function scorePercent(marks: readonly ScoredMark[]): number {
    const inGroup = (group: FeatureGroup) => marks.filter(m => m.group === group).length;
    const worthOf = new Map(
        FEATURE_GROUPS.map(g => [g, GROUP_WEIGHT_PERCENT[g] / Math.max(1, inGroup(g))]),
    );
    let earned = 0;
    let possible = 0;
    for (const { group, state } of marks) {
        if (state === 'na') continue;
        const worth = worthOf.get(group) ?? 0;
        earned += worth * FEATURE_SHARE[state];
        possible += worth;
    }
    if (possible === 0) return 0;
    const percent = (earned / possible) * 100;
    const scale = 10 ** PERCENT_DECIMALS;
    return Math.round(percent * scale) / scale;
}

/** The stars, the score, and what is missing, for a record. */
export function supportStars(file: SupportFile, today?: string): SupportStars {
    const entries = featureEntries(file);
    const percent = scorePercent(entries);
    /* a playthrough dated after `today` is not one that happened (SUPPORT-13) */
    const played =
        file.playthrough !== undefined && (today === undefined || file.playthrough.date <= today);
    const stars = starsForPercent(percent, played);
    return {
        stars,
        needsPlaythrough: !played && starsForPercent(percent, true) > stars,
        percent,
        missing: entries.filter(e => e.state !== 'yes' && e.state !== 'na').map(e => e.label),
        notInGame: entries
            .filter(e => e.state === 'na')
            .map(e => ({ name: e.label, reason: file.notInGameReasons[e.id] ?? '' })),
    };
}

/** "4.5 stars: 91%. Not yet: 3D tilt, ...". The percent is rounded down, so it never shows a
 * cut-off the stars didn't reach. */
export function supportStarsText(result: SupportStars): string {
    const unit = result.stars === 1 ? 'star' : 'stars';
    const head = `${result.stars} ${unit}: ${Math.floor(result.percent)}%`;
    const capped = result.needsPlaythrough ? `${head} (needs a playthrough for 5)` : head;
    return result.missing.length === 0
        ? capped
        : `${capped}. Not yet: ${result.missing.join(', ')}`;
}

export interface SupportGroupEntry {
    id: string;
    label: string;
    state: Exclude<FeatureValue, 'na'>;
    /** a partial's words for players */
    note?: string;
    subgroup?: MapSubgroup;
}

export interface SupportGroup {
    group: FeatureGroup;
    label: string;
    /** the features that are `yes` */
    have: number;
    /** the features listed: all but the `na` ones */
    of: number;
    /** every listed feature in list order, `na` left out; `no` is "not yet" where it is shown */
    entries: SupportGroupEntry[];
}

/** The popup's lists: every group with its features and its count, `na` left out (SUPPORT-24). */
export function supportGroups(file: SupportFile): SupportGroup[] {
    const entries = featureEntries(file);
    return FEATURE_GROUPS.map(group => {
        const listed = entries.flatMap((e: FeatureEntry): SupportGroupEntry[] =>
            e.group !== group || e.state === 'na'
                ? []
                : [
                      {
                          id: e.id,
                          label: e.label,
                          state: e.state,
                          ...(e.note !== undefined ? { note: e.note } : {}),
                          ...(e.subgroup !== undefined ? { subgroup: e.subgroup } : {}),
                      },
                  ],
        );
        return {
            group,
            label: GROUP_LABEL[group],
            have: listed.filter(e => e.state === 'yes').length,
            of: listed.length,
            entries: listed,
        };
    });
}

/** What the phone shows of a folded group: "Map 27 of 32". */
export const supportGroupCount = (g: SupportGroup): string => `${g.label} ${g.have} of ${g.of}`;

/** One feature as the popup writes it: "3D tilt: not yet", "Enemy health bars: partial, not on bosses". */
export function supportEntryText(e: SupportGroupEntry): string {
    if (e.state === 'yes') return e.label;
    if (e.state === 'no') return `${e.label}: not yet`;
    /* an empty note is one `move-support` left for a person to write (SUPPORT-26) */
    const note = e.note === '' ? 'to be filled in' : e.note;
    return `${e.label}: partial${note !== undefined ? `, ${note}` : ''}`;
}
