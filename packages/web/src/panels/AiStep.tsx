/* One step of Settings → Chat AI: open with its number and its question, or, finished, one line
 * with what was chosen and Change (SETTINGS-837). */
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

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

/* a step's chosen row, or its first field, or its first button */
const firstOf = (step: Element): HTMLElement | null =>
    step.querySelector<HTMLElement>('input:checked') ??
    step.querySelector<HTMLElement>('input') ??
    step.querySelector<HTMLElement>('button');

/* where the focus goes when the control that had it is gone: the first open step with something to
 * press (one still getting its list has nothing); with none, Start chatting or the busy model's card in
 * its place */
function nextFocus(root: HTMLElement): HTMLElement | null {
    for (const step of root.querySelectorAll('.ai-step.is-open')) {
        const first = firstOf(step);
        if (first !== null) return first;
    }
    return (
        root.querySelector<HTMLElement>('.ai-start:not(:disabled), .ai-busy button') ??
        root.querySelector<HTMLElement>('button:not(:disabled)')
    );
}

/** How long a press on what the setup has just focused is taken for the end of the last one. */
const SECOND_PRESS_MS = 300;

/* A key's or a controller's press on the control the focus was just moved to: the player meant what
 * was there before it. A finger or a mouse (a click with a `detail`) says itself where it presses; its
 * tap on a row's label can reach the radio button as a click without one, so there only a controller's
 * click, which the page makes, is held back. A key held down is STEAMENTRY-17's. */
function isSecondPress(ev: Event, moved: { el: HTMLElement; at: number }): boolean {
    if (ev.target !== moved.el) return false;
    const soon = performance.now() - moved.at < SECOND_PRESS_MS;
    if (ev instanceof KeyboardEvent) return (ev.key === 'Enter' || ev.key === ' ') && soon;
    if (!(ev instanceof MouseEvent) || ev.detail !== 0) return false;
    return soon && (moved.el.tagName === 'BUTTON' || !ev.isTrusted);
}

/** Keeps the focus in the setup when a step opens or closes under it, so a keyboard or a controller
 * goes on from the next step and never from the top of the page; and what it focuses so is not
 * pressed by the press that got there (SETTINGS-838). */
export function useFocusKept(root: RefObject<HTMLElement | null>): void {
    const inside = useRef(false);
    const moved = useRef<{ el: HTMLElement; at: number } | null>(null);
    /* read before this render reaches the page: afterwards the control that had the focus is gone */
    inside.current = root.current?.contains(document.activeElement) ?? false;
    useLayoutEffect(() => {
        const el = root.current;
        if (!inside.current || el === null || el.contains(document.activeElement)) return;
        const next = nextFocus(el);
        if (next === null) return;
        moved.current = { el: next, at: performance.now() };
        next.focus();
    });
    useEffect(() => {
        /* on the document: the root element is not always the same one */
        const onPress = (ev: Event) => {
            if (moved.current === null || !isSecondPress(ev, moved.current)) return;
            ev.preventDefault();
            ev.stopImmediatePropagation();
        };
        document.addEventListener('keydown', onPress, true);
        document.addEventListener('click', onPress, true);
        return () => {
            document.removeEventListener('keydown', onPress, true);
            document.removeEventListener('click', onPress, true);
        };
    }, []);
}
