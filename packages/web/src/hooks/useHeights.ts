import debug from 'debug';
import { useEffect, useState } from 'react';
import { HEIGHTS_MAX_BYTES, decodeHeights, heightsProblem, type HeightsData } from '@gameslate/sdk';
import { heightsUrlOf } from '../map/height-shade.js';

const log = debug('gameslate:map-heights');

/**
 * A drawing's heights file, fetched and checked again (MAP-77): the file is the plugin's, so its
 * magic, version, counts, exact length and every number are read before anything draws from it.
 * Null when it can't be had or isn't one, and the SVG is drawn (MAP-72).
 */
export async function fetchHeights(url: string): Promise<HeightsData | null> {
    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            log('no heights at %s: %d', url, resp.status);
            return null;
        }
        /* bounded before it is read: the file is the plugin's, and no heights file is this big */
        const announced = Number(resp.headers.get('content-length'));
        if (announced > HEIGHTS_MAX_BYTES) {
            log('heights at %s announce %d bytes', url, announced);
            return null;
        }
        const buffer = await resp.arrayBuffer();
        if (buffer.byteLength > HEIGHTS_MAX_BYTES) {
            log('heights at %s are %d bytes', url, buffer.byteLength);
            return null;
        }
        const bytes = new Uint8Array(buffer);
        const problem = heightsProblem(bytes);
        if (problem !== null) {
            log('heights at %s are %s', url, problem);
            return null;
        }
        return decodeHeights(bytes);
    } catch (error) {
        /* Recovered: offline or blocked: the SVG draws the ground as it always did */
        log('heights at %s failed: %O', url, error);
        return null;
    }
}

/* the URL without its revision (`?r=`): the same drawing, perhaps rebuilt */
const drawingOf = (url: string) => url.split('?')[0];

/**
 * The heights of the drawing at `svgUrl` when its SVG says it has some (`reach`), once loaded.
 * While a new revision of the same drawing loads they stay (as the plan's shapes do, MAP-32), so a
 * rebuild doesn't flip the map to the SVG and back (MAP-77); another drawing's are never returned.
 */
export function useHeights(svgUrl: string, reach: number | undefined): HeightsData | null {
    const url = reach === undefined ? null : heightsUrlOf(svgUrl);
    const [loaded, setLoaded] = useState<{ url: string; data: HeightsData | null } | null>(null);
    useEffect(() => {
        if (url === null) return;
        let cancelled = false;
        /* fetchHeights never rejects (a failure is recovered as null, so the SVG draws), and the then() sets the state: nothing to keep */
        void fetchHeights(url).then(data => {
            if (!cancelled) setLoaded({ url, data });
        });
        return () => {
            cancelled = true;
        };
    }, [url]);
    if (url === null || !loaded) return null;
    return drawingOf(loaded.url) === drawingOf(url) ? loaded.data : null;
}
