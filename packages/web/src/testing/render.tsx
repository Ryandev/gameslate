import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

/*
 * Renders a component into a detached container on react-dom, for component tests in jsdom
 * (*.test.tsx). The repo has no @testing-library/dom, which @testing-library/react needs.
 */
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

export function render(ui: ReactElement): {
    container: HTMLElement;
    /** the button whose text is or matches `name` */
    button: (name: string | RegExp) => HTMLButtonElement | undefined;
    text: () => string;
    click: (el: HTMLElement | undefined) => void;
} {
    const container = document.createElement('div');
    act(() => createRoot(container).render(ui));
    return {
        container,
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
