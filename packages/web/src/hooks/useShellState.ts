import { useCallback, useEffect, useRef, useState } from 'react';
import type { CellFocus } from '../map/map-types.js';

/** MAP-30: the cells a list's tap opened the map on, at the place it was tapped in. */
export type PlacedCellFocus = CellFocus & { locationId: string };

/** Screen-level UI state: modals, sheets and choices that survive switching panels. */
export function useShellState() {
    const [showGlobalSettings, setShowGlobalSettings] = useState(false);
    const [collectSheet, setCollectSheet] = useState<string | null>(null);
    const [missionsSubTab, setMissionsSubTab] = useState<'main' | 'side'>('main');
    const [cellFocus, setCellFocus] = useState<PlacedCellFocus | null>(null);
    /* numbered past a dropped focus too, so a late "centred" can't mark a later tap's */
    const focusSeq = useRef(0);
    const focusCells = useCallback((cells: readonly string[], locationId: string) => {
        focusSeq.current += 1;
        const seq = focusSeq.current;
        setCellFocus({ cells, locationId, seq, applied: false });
    }, []);
    /* MAP-30: the gold edge lasts until the next place: coming back doesn't bring it back */
    const leaveCellFocus = useCallback(
        (locationId: string) =>
            setCellFocus(prev => (prev && prev.locationId !== locationId ? null : prev)),
        [],
    );
    const markCellFocusApplied = useCallback(
        (seq: number) =>
            setCellFocus(prev => (prev && prev.seq === seq ? { ...prev, applied: true } : prev)),
        [],
    );
    useEffect(() => {
        if (!showGlobalSettings && !collectSheet) return;
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            setShowGlobalSettings(false);
            setCollectSheet(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [showGlobalSettings, collectSheet]);
    return {
        showGlobalSettings,
        setShowGlobalSettings,
        collectSheet,
        setCollectSheet,
        missionsSubTab,
        setMissionsSubTab,
        cellFocus,
        focusCells,
        leaveCellFocus,
        markCellFocusApplied,
    };
}
