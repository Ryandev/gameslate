import { useEffect, useState } from 'react';
import type { MapLayer } from '@gameslate/sdk';
import { backExitOf, type CameFrom } from '../map/exitTap.js';
import { LIT_END_MS } from './useFloorTags.js';

/** The exit that leads back to the place just left, lit for `LIT_END_MS` after an exit was tapped
 * (MAP-513): its id, or null (none leads back, or the moment is over). */
export function useLitExit(from: CameFrom | undefined, layers: readonly MapLayer[]): string | null {
    const [lit, setLit] = useState<string | null>(null);
    useEffect(() => {
        const id = from ? (backExitOf(layers, from)?.id ?? null) : null;
        setLit(id);
        if (id === null) return undefined;
        const t = setTimeout(() => setLit(null), LIT_END_MS);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- lit once per tap, not per floor read
    }, [from]);
    return lit;
}
