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
const mounted = new Set<Root>();
afterEach(() => {
    for (const root of mounted) act(() => root.unmount());
    mounted.clear();
});

export function render(ui: ReactElement): {
    container: HTMLElement;
    /** the button whose text is or matches `name` */
    button: (name: string | RegExp) => HTMLButtonElement | undefined;
    text: () => string;
    click: (el: HTMLElement | undefined) => void;
    /** renders new props into the same root, as a parent's re-render would */
    rerender: (next: ReactElement) => void;
    /** unmounts, running the components' cleanups */
    unmount: () => void;
} {
    const container = document.createElement('div');
    const root = createRoot(container);
    mounted.add(root);
    act(() => root.render(ui));
    return {
        container,
        rerender: next => act(() => root.render(next)),
        unmount: () => {
            mounted.delete(root);
            act(() => root.unmount());
        },
        button: name =>
            [...container.querySelectorAll('button')].find(b => {
                const label = b.textContent?.trim() ?? '';
                return typeof name === 'string' ? label === name : name.test(label);
            }),
        text: () => container.textContent ?? '',
        click: el => {
            if (!el) throw new Error('nothing to click');
            act(() => el.click());
        },
    };
}
