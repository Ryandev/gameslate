import { useEffect } from 'react';
import { useLatest } from './useLatest.js';

/**
 * Runs `reset` on mount and whenever `place` changes, and at no other time: data objects that are
 * replaced while the place stays the same (a refreshed map config) must not trigger it.
 */
export function useOnPlaceChange(place: string, reset: () => void): void {
    const resetRef = useLatest(reset);
    useEffect(() => {
        resetRef.current();
    }, [place, resetRef]);
}
