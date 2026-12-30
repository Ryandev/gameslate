import type { DemoRoute } from './demoData.js';
import { guard } from '@mabelguide/sdk';

/** The paths the PC answers; the demo answers them from its snapshot or says it can't. */
const PC_PATH = /^\/(api|local-assets|registry|healthz)(\/|$)/;

export const NOT_IN_THE_DEMO = 'not-in-the-demo';

export interface DemoFetchOptions {
    routes: Readonly<Record<string, DemoRoute>>;
    /** the page's own origin */
    origin: string;
    /** answers everything that isn't the PC's: the page's own scripts, fonts and pictures */
    fallback: typeof fetch;
    /** a PC path the demo has no answer for (the page lists them) */
    onUnanswered: (method: string, path: string) => void;
    /** a read the PC would answer 404 right now: nothing built yet while the map builds (DEMO-37) */
    notBuiltYet?: (path: string) => boolean;
}

function requestOf(input: RequestInfo | URL, init: RequestInit | undefined, origin: string) {
    const raw = input instanceof Request ? input.url : String(input);
    const url = new URL(raw, origin);
    const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    return { url, method };
}

function answer(route: DemoRoute, method: string): Response {
    const headers = new Headers({ 'content-type': route.contentType });
    if (route.etag) headers.set('etag', route.etag);
    return new Response(method === 'HEAD' ? null : route.body, { status: route.status, headers });
}

/**
 * A `fetch` for the demo page: a read of a path the PC would answer is answered from the
 * snapshot; any other request to the PC's paths (a write, or a read the demo has none for) is
 * answered 501 "not in the demo", never an empty success; a request to another origin is refused
 * (nothing leaves the page, DEMO-08); everything else is the page's own files.
 */
export function createDemoFetch(opts: DemoFetchOptions): typeof fetch {
    return async (input, init) => {
        const { url, method } = requestOf(input, init, opts.origin);
        guard(
            url.origin === opts.origin,
            `the demo page makes no request outside its own origin: ${url.origin}`,
        );
        if (!PC_PATH.test(url.pathname)) return opts.fallback(input, init);
        const route = method === 'GET' || method === 'HEAD' ? opts.routes[url.pathname] : undefined;
        if (route) return answer(route, method);
        if ((method === 'GET' || method === 'HEAD') && opts.notBuiltYet?.(url.pathname)) {
            return new Response(JSON.stringify({ error: 'not built yet', path: url.pathname }), {
                status: 404,
                headers: { 'content-type': 'application/json' },
            });
        }
        opts.onUnanswered(method, url.pathname);
        return new Response(JSON.stringify({ error: NOT_IN_THE_DEMO, path: url.pathname }), {
            status: 501,
            headers: { 'content-type': 'application/json' },
        });
    };
}
