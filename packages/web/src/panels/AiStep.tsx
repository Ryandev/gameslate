/* One step of Settings → Chat AI: open with its number and its question, or, finished, one line
 * with what was chosen and Change (SETTINGS-837). */
import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

export interface StepState {
    open: boolean;
    /** opens a finished step */
    onChange: () => void;
    /** closes one that is finished but was kept open; undefined while it needs an answer */
    onDone?: (() => void) | undefined;
}

export function AiStep(props: {
    n: number;
    /** the open step's words */
    title: string;
    /** the open step, handed its heading's id to name its rows by */
    children: (titleId: string) => ReactNode;
    /** the finished line: what it is, and what was chosen */
    label: string;
    value: string;
    /** under the finished line, what is still worth knowing */
    note?: ReactNode;
    state: StepState;
}) {
    const id = useId();
    const { open, onChange, onDone } = props.state;
    if (!open) {
        return (
            <div className="ai-step is-done">
                <div className="ai-step-head">
                    <span className="ai-step-mark" aria-hidden="true">
                        ✓
                    </span>
                    <p className="ai-step-chosen">
                        <span className="ai-step-label">{props.label}</span>
                        <span className="ai-step-value">{props.value}</span>
                    </p>
                    <button
                        type="button"
                        className="text-link-btn"
                        aria-label={`Change ${props.label}`}
                        onClick={onChange}
                    >
                        Change
                    </button>
                </div>
                {props.note}
            </div>
        );
    }
    return (
        <section className="ai-step is-open" aria-labelledby={id}>
            <div className="ai-step-head">
                <span className="ai-step-mark" aria-hidden="true">
                    {props.n}
                </span>
                <h3 id={id}>{props.title}</h3>
                {onDone && (
                    <button type="button" className="text-link-btn ai-step-close" onClick={onDone}>
                        Done
                    </button>
                )}
            </div>
            {props.children(id)}
        </section>
    );
}

/* where the focus goes when the control that had it is gone: the first open step's chosen row, or
 * its first field; with none open, Start chatting, or the busy model's card in its place */
function nextFocus(root: HTMLElement): HTMLElement | null {
    const open = root.querySelector('.ai-step.is-open');
    if (open === null) return root.querySelector<HTMLElement>('.ai-start, .ai-busy button');
    return (
        open.querySelector<HTMLElement>('input:checked') ??
        open.querySelector<HTMLElement>('input') ??
        open.querySelector<HTMLElement>('button')
    );
}

/** Keeps the focus in the setup when a step opens or closes under it, so a keyboard or a controller
 * goes on from the next step and never from the top of the page (SETTINGS-838). */
export function useFocusKept(root: RefObject<HTMLElement | null>): void {
    const inside = useRef(false);
    /* read before this render reaches the page: afterwards the control that had the focus is gone */
    inside.current = root.current?.contains(document.activeElement) ?? false;
    useLayoutEffect(() => {
        const el = root.current;
        if (!inside.current || el === null || el.contains(document.activeElement)) return;
        nextFocus(el)?.focus();
    });
}
