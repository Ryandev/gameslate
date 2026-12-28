import { useEffect, useRef } from 'react';

/**
 * Brings an element into view when `key` changes to a truthy value after the first render (a
 * detail or card the player just opened). On a phone what opens below can be past the screen's
 * bottom, and then nothing seems to happen (docs/game-skins.md, UI checklist 11). `skip`, read when
 * `key` changes and not itself a reason to scroll, holds the scroll back (a question is showing).
 */
export function useScrolledIntoView<T extends HTMLElement>(
    key: unknown,
    onMount = false,
    skip = false,
) {
    const ref = useRef<T>(null);
    const mounted = useRef(false);
    const skipped = useRef(skip);
    skipped.current = skip;
    useEffect(() => {
        const first = !mounted.current;
        mounted.current = true;
        if (!key || skipped.current || (first && !onMount)) return;
        ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [key, onMount]);
    return ref;
}
