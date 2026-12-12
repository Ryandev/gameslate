import type { CollectibleStatus } from '@gameslate/sdk';

export interface ChecklistFilter {
    /** the sheet's own All filter, against its default Missing */
    showAll: boolean;
    /** ITEMS-21: the not found are counted, never named */
    hideNotFound: boolean;
    /** ITEMS-22: the found leave the list */
    hideFound: boolean;
}

/**
 * The rows a checklist names, and how many not found it keeps back. Once either Items option is
 * on it decides, and the sheet's own filter is ignored. A row whose state isn't read is always
 * named: unknown is never counted as not found (fail-loud.md).
 */
export function checklistRowsShown<R extends { status: CollectibleStatus }>(
    rows: readonly R[],
    filter: ChecklistFilter,
): { shown: R[]; notFoundHidden: number } {
    const optionOn = filter.hideNotFound || filter.hideFound;
    const named = (status: CollectibleStatus): boolean => {
        switch (status) {
            case 'untracked':
                return true;
            case 'collected':
                return optionOn ? !filter.hideFound : filter.showAll;
            case 'missing':
                return !filter.hideNotFound;
        }
    };
    return {
        shown: rows.filter(r => named(r.status)),
        notFoundHidden: filter.hideNotFound ? rows.filter(r => r.status === 'missing').length : 0,
    };
}
