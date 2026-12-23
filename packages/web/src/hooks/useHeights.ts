import debug from 'debug';
import { useEffect, useState } from 'react';
import { decodeHeights, heightsProblem, type HeightsData } from '@gameslate/sdk';
import { heightsUrlOf } from '../map/height-shade.js';

const log = debug('gameslate:map-heights');

/**
 * A drawing's heights file, fetched and checked again (MAP-74): the file is the plugin's, so its
 * magic, version, counts, exact length and every number are read before anything draws from it.
 * Null when it can't be had or isn't one, and the SVG is drawn (MAP-69).
 */
export async function fetchHeights(url: string): Promise<HeightsData | null> {
    try {
        const resp = await fetch(url);
        if (!resp.ok) {
            log('no heights at %s: %d', url, resp.status);
            return null;
        }
        const bytes = new Uint8Array(await resp.arrayBuffer());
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

/** The heights of the drawing at `svgUrl` when its SVG says it has some (`reach`), once loaded. */
export function useHeights(svgUrl: string, reach: number | undefined): HeightsData | null {
    const url = reach === undefined ? null : heightsUrlOf(svgUrl);
    const [loaded, setLoaded] = useState<{ url: string; data: HeightsData | null } | null>(null);
    useEffect(() => {
        if (url === null) return;
        let cancelled = false;
        void fetchHeights(url).then(data => {
            if (!cancelled) setLoaded({ url, data });
        });
        return () => {
            cancelled = true;
        };
    }, [url]);
    return url !== null && loaded?.url === url ? loaded.data : null;
}
