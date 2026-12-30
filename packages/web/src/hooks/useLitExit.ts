import { useEffect, useRef, useState } from 'react';
import type { MapLandmark } from '@mabelguide/sdk';
import { backExitsOf, type CameFrom } from '../map/exitTap.js';
import { LIT_END_MS } from './useFloorTags.js';

const NONE: readonly string[] = [];

/** The exits that lead back to the place just left, among the pins drawn on the floor shown, lit
 * for `LIT_END_MS` after an exit was tapped (MAP-519): their ids, none while there is none or the
 * moment is over. Once per tap, from when such a pin is first drawn (the layers may arrive late). */
export function useLitExit(
    from: CameFrom | undefined,
    drawn: readonly MapLandmark[],
): readonly string[] {
    const [lit, setLit] = useState<readonly string[]>(NONE);
    const found = from ? backExitsOf(drawn, from).map(lm => lm.id) : NONE;
    const key = found.join('\n');
    const done = useRef<CameFrom | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        if (key === '' || done.current === from) return;
        done.current = from;
        clearTimeout(timer.current);
        setLit(key.split('\n'));
        timer.current = setTimeout(() => setLit(NONE), LIT_END_MS);
    }, [from, key]);
    useEffect(() => () => clearTimeout(timer.current), []);
    return lit;
}
