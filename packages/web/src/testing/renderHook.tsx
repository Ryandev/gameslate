import { guard } from '@mabelguide/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

/*
 * A minimal renderHook on react-dom (the repo has @testing-library/react but not its
 * @testing-library/dom peer, which renderHook needs). Use in jsdom (*.test.tsx) only.
 */
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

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
    act(() => root.render(<Probe />));
    return {
        result: {
            get current(): T {
                guard(box.current !== undefined, 'hook has not rendered');
                return box.current;
            },
        },
        rerender: () => act(() => root.render(<Probe />)),
        unmount: () => act(() => root.unmount()),
    };
}
