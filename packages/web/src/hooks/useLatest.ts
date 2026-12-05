import { useRef, type MutableRefObject } from 'react';

/**
 * A ref that always holds the latest value. For effects that must run on specific triggers but
 * call functions (or read values) recreated every render: reading `ref.current` inside the effect
 * gets the current one without making it a dependency that would re-run the effect each render.
 */
export function useLatest<T>(value: T): MutableRefObject<T> {
    const ref = useRef(value);
    ref.current = value;
    return ref;
}
