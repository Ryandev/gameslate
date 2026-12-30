import type { CollectibleEntry } from '@mabelguide/sdk';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
 * list in view are hidden, so Back finds the Missing / All filter as it was; the scroll a browser
 * drops from a hidden scroller is put back (ITEMS-87). Key it by `root`: a different first list
 * starts again.
 */
export function ChecklistStack(props: {
    root: string;
    canOpen: (setId: string) => boolean;
    renderSheet: (setId: string, nav: ChecklistNav) => ReactNode;
}) {
    const [stack, setStack] = useState<string[]>([props.root]);
    const last = stack.length - 1;
    return stack.map((id, i) => (
        <StackLevel key={id} hidden={i !== last}>
            {props.renderSheet(id, {
                onOpenList: target => setStack(s => openList(s, target)),
                canOpenList: props.canOpen,
                onBack: i > 0 ? () => setStack(backFrom) : undefined,
            })}
        </StackLevel>
    ));
}

/* One list's wrapper: it remembers where its sheet was scrolled and puts that back when it is
 * shown again, since a display:none scroller loses its position. */
function StackLevel(props: { hidden: boolean; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const scrolled = useRef(0);
    useLayoutEffect(() => {
        const sheet = ref.current?.querySelector<HTMLElement>('.settings-modal');
        if (!props.hidden && sheet) sheet.scrollTop = scrolled.current;
    }, [props.hidden]);
    return (
        <div
            ref={ref}
            hidden={props.hidden}
            onScrollCapture={e => {
                if (!props.hidden && e.target instanceof HTMLElement) {
                    scrolled.current = e.target.scrollTop;
                }
            }}
        >
            {props.children}
        </div>
    );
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
