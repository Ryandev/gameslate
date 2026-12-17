import type { CollectibleStatus, SpoilerLevel, SpoilerView } from '@gameslate/sdk';

export interface ChecklistFilter {
    /** the sheet's own All filter, against its default Missing */
    showAll: boolean;
    /** the game's spoiler level: below "Everything" it decides, as an option does (SPOILERS-09) */
    level: SpoilerLevel;
    /** ITEMS-22: the found leave the list */
    hideFound: boolean;
    /** ITEMS-44: a set listing only what's left (`rows: 'left'`): the found are never named */
    leftOnly?: boolean;
}

/**
 * The rows a checklist names, the "?" rows it draws, and how many not found it keeps back
 * unnamed. Below
 * level 3, or with "Hide items found" on, the sheet's own filter is ignored. A row whose state
 * isn't read is named unless the level keeps it back: unknown is never counted as not found
 * (fail-loud.md).
 */
export function checklistRowsShown<R extends { status: CollectibleStatus; view: SpoilerView }>(
    rows: readonly R[],
    filter: ChecklistFilter,
): { shown: R[]; unseen: R[]; notFoundHidden: number } {
    const optionOn = filter.level !== 'all' || filter.hideFound;
    const named = (status: CollectibleStatus): boolean => {
        switch (status) {
            case 'untracked':
            case 'missing':
                return true;
            case 'collected':
                if (filter.leftOnly === true) return false;
                return optionOn ? !filter.hideFound : filter.showAll;
        }
    };
    return {
        shown: rows.filter(r => r.view === 'shown' && named(r.status)),
        unseen: rows.filter(r => r.view === 'masked'),
        /* SPOILERS-22: a row not read isn't counted as not found, not even without a number */
        notFoundHidden: rows.filter(r => r.view === 'withheld' && r.status !== 'untracked').length,
    };
}
