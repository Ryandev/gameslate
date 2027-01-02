import { useRef, type ReactNode } from 'react';
import { useArrowFocus } from '../gamepad/arrowFocus.js';

/* A page with the arrow keys' own focus handler mounted (useArrowFocus), a button above and one below
 * what is tried: what the tests of a row's Up and Down share (STEAMENTRY-34). */
export function ArrowPage(props: { children: ReactNode }) {
    const page = useRef<HTMLDivElement>(null);
    useArrowFocus(page);
    return (
        <div ref={page}>
            <button type="button">Above</button>
            {props.children}
            <button type="button">Below</button>
        </div>
    );
}

const ROW = '[role=tablist], [role=radiogroup], .depth-pills';
const CELL_PX = 100;

/* jsdom lays nothing out, so each row of controls (a tab row, or a control alone) is given a line of its
 * own, top to bottom in page order, and its buttons a place along it */
export function layOut(root: HTMLElement): void {
    const lines = new Map<Element, number>();
    const columns = new Map<Element, number>();
    const controls = root.querySelectorAll<HTMLElement>('button, select, input, a[href]');
    for (const control of controls) {
        const line = control.closest(ROW) ?? control;
        if (!lines.has(line)) lines.set(line, lines.size);
        const column = columns.get(line) ?? 0;
        columns.set(line, column + 1);
        const left = column * CELL_PX;
        const top = (lines.get(line) ?? 0) * CELL_PX;
        control.getBoundingClientRect = () => new DOMRect(left, top, CELL_PX - 10, CELL_PX - 10);
    }
}
