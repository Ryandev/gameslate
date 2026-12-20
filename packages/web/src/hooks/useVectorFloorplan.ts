import { useEffect, useState } from 'react';
import {
    parseVectorFloorplan,
    type ParsedPolygon,
    type ParsedVectorFloorplan,
} from '../map/floorplan.js';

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
        /* Recovered: offline or blocked: the image fallback loads (or fails) the same URL visibly */
        return UNAVAILABLE;
    }
}

/* the URL without its revision (`?r=`): the same drawing, perhaps rebuilt */
const drawingOf = (url: string) => url.split('?')[0];

/**
 * A layer's floorplan SVG, fetched and parsed into vector shapes for sharp zooming. Results are
 * tagged with their URL: while another floor's SVG loads (or after it failed), the previous
 * floor's shapes and rooms are never returned for this one. While a new revision of the same
 * drawing loads (MAP-32), the one before stays drawn, unsettled, so a rebuild doesn't blank the map.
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
    if (loaded?.url === url) return loaded.result;
    /* drawn, but not settled: a search for a cell the rebuild adds waits for it (MAP-30) */
    return loaded && drawingOf(loaded.url) === drawingOf(url)
        ? { ...loaded.result, settled: false }
        : LOADING;
}
