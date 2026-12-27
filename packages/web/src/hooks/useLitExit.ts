import { useEffect, useRef, useState } from 'react';
import type { MapLandmark } from '@gameslate/sdk';
import { backExitOf, type CameFrom } from '../map/exitTap.js';
import { LIT_END_MS } from './useFloorTags.js';

/** The exit that leads back to the place just left, among the pins drawn on the floor shown, lit
 * for `LIT_END_MS` after an exit was tapped (MAP-513): its id, or null (none leads back, or the
 * moment is over). Once per tap, from when such a pin is first drawn (the layers may arrive late). */
export function useLitExit(
    from: CameFrom | undefined,
    drawn: readonly MapLandmark[],
): string | null {
    const [lit, setLit] = useState<string | null>(null);
    const id = from ? (backExitOf(drawn, from)?.id ?? null) : null;
    const done = useRef<CameFrom | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        if (id === null || done.current === from) return;
        done.current = from;
        clearTimeout(timer.current);
        setLit(id);
        timer.current = setTimeout(() => setLit(null), LIT_END_MS);
    }, [from, id]);
    useEffect(() => () => clearTimeout(timer.current), []);
    return lit;
}
