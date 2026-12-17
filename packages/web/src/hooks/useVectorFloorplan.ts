import { useEffect, useState } from 'react';
import {
    parseVectorFloorplan,
    type ParsedPolygon,
    type ParsedVectorFloorplan,
} from '../floorplan.js';

export interface VectorFloorplanResult {
    /** null until loaded, or when the SVG can't be fetched or parsed (the map then shows it as an image). */
    plan: ParsedVectorFloorplan | null;
    /** The floor's room outlines (for nudge highlights); empty until loaded. */
    roomPolygons: ParsedPolygon[];
    /** whether this floor's fetch has finished, loaded or not (MAP-30 waits for it) */
    settled: boolean;
}

const LOADING: VectorFloorplanResult = { plan: null, roomPolygons: [], settled: false };
const UNAVAILABLE: VectorFloorplanResult = { plan: null, roomPolygons: [], settled: true };

async function fetchFloorplan(url: string): Promise<VectorFloorplanResult> {
    try {
        const resp = await fetch(url);
        if (!resp.ok) return UNAVAILABLE;
        const plan = parseVectorFloorplan(await resp.text());
        return plan ? { plan, roomPolygons: plan.activePolys, settled: true } : UNAVAILABLE;
    } catch {
        /* offline or blocked: the image fallback loads (or fails) the same URL visibly */
        return UNAVAILABLE;
    }
}

/**
 * A layer's floorplan SVG, fetched and parsed into vector shapes for sharp zooming. Results are
 * tagged with their URL: while another floor's SVG loads (or after it failed), the previous
 * floor's shapes and rooms are never returned for this one.
 */
export function useVectorFloorplan(url: string): VectorFloorplanResult {
    const [loaded, setLoaded] = useState<{ url: string; result: VectorFloorplanResult } | null>(
        null,
    );
    useEffect(() => {
        let cancelled = false;
        void fetchFloorplan(url).then(result => {
            if (!cancelled) setLoaded({ url, result });
        });
        return () => {
            cancelled = true;
        };
    }, [url]);
    return loaded?.url === url ? loaded.result : LOADING;
}
