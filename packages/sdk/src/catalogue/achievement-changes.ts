import type { AchievementList } from './achievements.js';

/** What a list's release changed, by id (ACHIEVE-06). */
export interface AchievementChanges {
    added: string[];
    removed: string[];
    /** the title or the description differs */
    reworded: string[];
    /** the credit's date, when it moved (or a credit came or went) */
    creditDate: { before: string | undefined; after: string | undefined } | null;
}

/**
 * The release check's comparison of a list with the one released before: only ids, titles,
 * descriptions and the credit's date. A link, a place or a flag changed alone reports nothing, so a
 * "refreshed" list can't carry anything else along (ACHIEVE-06); the pack's own tests hold those.
 */
export function compareAchievementLists(
    released: AchievementList | undefined,
    next: AchievementList | undefined,
): AchievementChanges {
    const before = new Map((released?.entries ?? []).map(a => [a.id, a]));
    const after = new Map((next?.entries ?? []).map(a => [a.id, a]));
    const creditBefore = released?.credit?.date;
    const creditAfter = next?.credit?.date;
    return {
        added: [...after.keys()].filter(id => !before.has(id)),
        removed: [...before.keys()].filter(id => !after.has(id)),
        reworded: [...after].flatMap(([id, a]) => {
            const was = before.get(id);
            return was && (was.title !== a.title || was.description !== a.description) ? [id] : [];
        }),
        creditDate:
            creditBefore === creditAfter ? null : { before: creditBefore, after: creditAfter },
    };
}

/** Whether a release's list changed at all, as far as ACHIEVE-06 looks. */
export const achievementChangesAny = (changes: AchievementChanges): boolean =>
    changes.added.length + changes.removed.length + changes.reworded.length > 0 ||
    changes.creditDate !== null;
