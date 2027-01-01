import { guard } from '@mabelguide/sdk';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach } from 'vitest';

/*
 * A minimal renderHook on react-dom (the repo has @testing-library/react but not its
 * @testing-library/dom peer, which renderHook needs). Use in jsdom (*.test.tsx) only.
 */
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* every root still mounted when a test ends is unmounted, so a render or a fetch a hook started
 * can't land after jsdom is torn down ("window is not defined", which failed a full check from
 * useMapRouting.test.tsx on 2026-12-31, #1261): render.tsx does the same for components */
const mounted = new Set<Root>();
afterEach(() => {
    for (const root of mounted) act(() => root.unmount());
    mounted.clear();
});

export function renderHook<T>(useHook: () => T): {
    result: { current: T };
    /** Renders again (the hook reads whatever its closure's variables hold now). */
    rerender: () => void;
    unmount: () => void;
} {
    const box: { current?: T } = {};
    function Probe() {
        box.current = useHook();
        return null;
    }
    const root = createRoot(document.createElement('div'));
    mounted.add(root);
    act(() => root.render(<Probe />));
    return {
        result: {
            get current(): T {
                guard(box.current !== undefined, 'hook has not rendered');
                return box.current;
            },
        },
        rerender: () => act(() => root.render(<Probe />)),
        unmount: () => {
            mounted.delete(root);
            act(() => root.unmount());
        },
    };
}
