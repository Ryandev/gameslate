import { guardNotNull } from '@mabelguide/sdk';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach } from 'vitest';

/*
 * Renders a component into a detached container on react-dom, for component tests in jsdom
 * (*.test.tsx). The repo has no @testing-library/dom, which @testing-library/react needs.
 */
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* every root still mounted when a test ends is unmounted, so a fetch the component started can't
 * resolve into a render after jsdom is torn down ("window is not defined", which failed a full
 * check on 2026-12-12 from AiSection.test.tsx) */
const mounted = new Map<Root, HTMLElement>();
afterEach(() => {
    for (const [root, container] of mounted) {
        act(() => root.unmount());
        container.remove();
    }
    mounted.clear();
});

/** An element's text as a screen reader gets it: a picture (`role="img"`) by its name, in brackets. */
export function spokenText(node: Node): string {
    if (node instanceof Element && node.getAttribute('role') === 'img')
        return `[${node.getAttribute('aria-label') ?? ''}]`;
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    return [...node.childNodes].map(spokenText).join('');
}

/** An element's description as a screen reader gets it: the text of the elements its
 * `aria-describedby` names, found in `root` (a detached render has no document to look them up
 * in), joined by spaces; null when it names none. */
export function spokenDescription(el: Element, root: ParentNode): string | null {
    const ids = el.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean) ?? [];
    if (ids.length === 0) return null;
    return ids
        .map(id => {
            const target = root.querySelector(`[id="${id}"]`);
            guardNotNull(target, () => `aria-describedby names "${id}", which isn't rendered`);
            return spokenText(target).trim();
        })
        .join(' ');
}

export function render(
    ui: ReactElement,
    options: {
        /** attach the container to document.body BEFORE the first render, as a browser has a page:
         * a page that places the focus while it first draws loses it in a detached container,
         * so every focus test sets this (#1100) */
        attached?: boolean;
    } = {},
): {
    container: HTMLElement;
    /** the button whose text is or matches `name` */
    button: (name: string | RegExp) => HTMLButtonElement | undefined;
    text: () => string;
    /** the text with each picture said by its name in brackets ("1/3 · 1 [Not tracked]") */
    spoken: () => string;
    click: (el: HTMLElement | undefined) => void;
    /** renders new props into the same root, as a parent's re-render would */
    rerender: (next: ReactElement) => void;
    /** unmounts, running the components' cleanups */
    unmount: () => void;
} {
    const container = document.createElement('div');
    if (options.attached === true) document.body.append(container);
    const root = createRoot(container);
    mounted.set(root, container);
    act(() => root.render(ui));
    return {
        container,
        rerender: next => act(() => root.render(next)),
        unmount: () => {
            mounted.delete(root);
            act(() => root.unmount());
            container.remove();
        },
        button: name =>
            [...container.querySelectorAll('button')].find(b => {
                const label = b.textContent?.trim() ?? '';
                return typeof name === 'string' ? label === name : name.test(label);
            }),
        text: () => container.textContent ?? '',
        spoken: () => spokenText(container),
        click: el => {
            guardNotNull(el, 'nothing to click');
            act(() => el.click());
        },
    };
}
