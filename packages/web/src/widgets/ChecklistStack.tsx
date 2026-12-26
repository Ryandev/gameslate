import type { CollectibleEntry } from '@gameslate/sdk';
import { useState, type ReactNode } from 'react';
import type { ChecklistSheetProps } from './ChecklistSheet.js';
import { backFrom, openList } from './checklistOpen.js';

/** What a sheet is given so a row can open another list and the sheet can go back (ITEMS-85). */
export interface ChecklistNav {
    onOpenList: (setId: string) => void;
    /** the list is one the page has loaded: a row opens only one of these */
    canOpenList: (setId: string) => boolean;
    /** absent on the first list */
    onBack: (() => void) | undefined;
}

/**
 * The lists a player opened one from another. Every list stays mounted and the ones under the
 * list in view are hidden, so Back finds the Missing / All filter and the scroll as they were
 * (ITEMS-87). Key it by `root`: a different first list starts again.
 */
export function ChecklistStack(props: {
    root: string;
    canOpen: (setId: string) => boolean;
    renderSheet: (setId: string, nav: ChecklistNav) => ReactNode;
}) {
    const [stack, setStack] = useState<string[]>([props.root]);
    const last = stack.length - 1;
    return stack.map((id, i) => (
        <div key={id} hidden={i !== last}>
            {props.renderSheet(id, {
                onOpenList: target => setStack(s => openList(s, target)),
                canOpenList: props.canOpen,
                onBack: i > 0 ? () => setStack(backFrom) : undefined,
            })}
        </div>
    ));
}

/** The list a row opens, when this sheet can open lists and has it loaded (ITEMS-86). */
export function listOpenedBy(
    entry: CollectibleEntry,
    props: Pick<ChecklistSheetProps, 'onOpenList' | 'canOpenList'>,
): string | null {
    const target = entry.opens?.checklist;
    if (target === undefined || !props.onOpenList || !props.canOpenList?.(target)) return null;
    return target;
}

/** A row's arrow to the list it opens, said once for a screen reader on the heading. */
export function OpensGo({ label }: { label: string }) {
    return (
        <span className="collect-opens-go" role="img" aria-label={label}>
            <span className="counter-chev" />
        </span>
    );
}
