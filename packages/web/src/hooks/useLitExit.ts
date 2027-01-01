import { useEffect, useRef, useState } from 'react';
import type { MapLandmark } from '@mabelguide/sdk';
import { backExitsOf, backFloorExitsOf, type CameFrom } from '../map/exitTap.js';
import { LIT_END_MS } from './useFloorTags.js';

const NONE: readonly string[] = [];

/** The floor of a place just left by tapping a way out that names another floor of it (MAP-640). */
export interface FloorLeft {
    floorId: string;
    placeId: string;
}

/** The exits that lead back to the place just left, or to the floor just left, among the pins drawn
 * on the floor shown, lit for `LIT_END_MS` after an exit was tapped (MAP-519, MAP-640): their ids,
 * none while there is none or the moment is over. Once per tap, from when such a pin is first
 * drawn (the layers may arrive late). */
export function useLitExit(
    from: CameFrom | undefined,
    drawn: readonly MapLandmark[],
    floorLeft?: FloorLeft,
): readonly string[] {
    const [lit, setLit] = useState<readonly string[]>(NONE);
    const found = [
        /* the tap just made: a stair tap later than the tap into this place lights only its own way back */
        ...(from && !floorLeft ? backExitsOf(drawn, from) : []),
        ...(floorLeft ? backFloorExitsOf(drawn, floorLeft) : []),
    ].map(lm => lm.id);
    const key = found.join('\n');
    const done = useRef<{ from?: CameFrom; floorLeft?: FloorLeft } | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        if (key === '') return;
        if (done.current && done.current.from === from && done.current.floorLeft === floorLeft)
            return;
        done.current = { from, floorLeft };
        clearTimeout(timer.current);
        setLit(key.split('\n'));
        timer.current = setTimeout(() => setLit(NONE), LIT_END_MS);
    }, [from, floorLeft, key]);
    useEffect(() => () => clearTimeout(timer.current), []);
    return lit;
}
