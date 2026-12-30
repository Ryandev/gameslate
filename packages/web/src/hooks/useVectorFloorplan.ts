import { useEffect, useState } from 'react';
import {
    parseVectorFloorplan,
    type ParsedPolygon,
    type ParsedVectorFloorplan,
} from '../map/floorplan.js';
import { retryDelayMs } from '../session/retryDelay.js';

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

const HTTP_NOT_FOUND = 404;

/* the plan, or `again` when the PC didn't give it: a file that isn't there stays so */
async function fetchFloorplan(
    url: string,
): Promise<{ result: VectorFloorplanResult; again: boolean }> {
    try {
        const resp = await fetch(url);
        if (!resp.ok) return { result: UNAVAILABLE, again: resp.status !== HTTP_NOT_FOUND };
        const plan = parseVectorFloorplan(await resp.text());
        const result = plan ? { plan, roomPolygons: plan.activePolys, settled: true } : UNAVAILABLE;
        return { result, again: false };
    } catch {
        /* Recovered: offline or blocked: the image fallback stands in, and it is asked for again */
        return { result: UNAVAILABLE, again: true };
    }
}

/* SPOILERS-85: the drawing asked for at this moment, so a page of pictures cut by one floor asks
 * once. Dropped as it answers, so a retry or a rebuilt drawing is a new request (MAP-32, MAP-594). */
const inFlight = new Map<string, ReturnType<typeof fetchFloorplan>>();

function fetchFloorplanOnce(url: string): ReturnType<typeof fetchFloorplan> {
    const running = inFlight.get(url);
    if (running) return running;
    const asked = fetchFloorplan(url).finally(() => inFlight.delete(url));
    inFlight.set(url, asked);
    return asked;
}

/* the URL without its revision (`?r=`): the same drawing, perhaps rebuilt */
const drawingOf = (url: string) => url.split('?')[0];

/**
 * A layer's floorplan SVG, fetched and parsed into vector shapes for sharp zooming. Results are
 * tagged with their URL: while another floor's SVG loads (or after it failed), the previous
 * floor's shapes and rooms are never returned for this one. While a new revision of the same
 * drawing loads (MAP-32), the one before stays drawn, unsettled, so a rebuild doesn't blank the map.
 */
export function useVectorFloorplan(url: string | null): VectorFloorplanResult {
    const [loaded, setLoaded] = useState<{ url: string; result: VectorFloorplanResult } | null>(
        null,
    );
    useEffect(() => {
        /* no drawing asked for (a caller with no floor to cut, SPOILERS-85): nothing is fetched */
        if (url === null) return undefined;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ask = async (failures: number): Promise<void> => {
            const { result, again } = await fetchFloorplanOnce(url);
            if (cancelled) return;
            setLoaded({ url, result });
            /* safe to drop: fetchFloorplan recovers from every failure itself (MAP-594) */
            if (again) timer = setTimeout(() => void ask(failures + 1), retryDelayMs(failures + 1));
        };
        /* safe to drop: as above */
        void ask(0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [url]);
    if (url === null) return LOADING;
    if (loaded?.url === url) return loaded.result;
    /* drawn, but not settled: a search for a cell the rebuild adds waits for it (MAP-30) */
    return loaded && drawingOf(loaded.url) === drawingOf(url)
        ? { ...loaded.result, settled: false }
        : LOADING;
}
