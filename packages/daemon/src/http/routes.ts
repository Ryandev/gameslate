import type http from 'node:http';

/* The daemon's HTTP routes are one table (http-routes.ts `routesFor`): each module contributes its
 * own entries, so a new route is an entry in its module, not a branch in the request handler. */

export type RouteMethod = 'GET' | 'POST' | 'OPTIONS';

/**
 * Who may use a route or send a WebSocket message (PAIRING-69, 27, 60): any device that can
 * connect (a short list: PAIRING-70), only a paired device or the PC, only the primary (the primary device) or the PC, or only
 * the PC itself. Required on every route and message, so a new one is never open by default;
 * `handleHttp` and the WebSocket session refuse the rest.
 */
export type Who = 'anyone' | 'paired' | 'primary' | 'pc';

export interface Route {
    /** absent: any method */
    method?: RouteMethod;
    /** the whole path, or with `prefix` how it starts */
    path: string;
    prefix?: boolean;
    /** who may use it: gated before `handle` runs (http-routes.ts) */
    who: Who;
    /** the body a refusal by `who` answers, when the route's client reads another shape than
     * `{ error }` */
    refusal?: (error: string) => unknown;
    /** `rest` is what follows a prefix (empty for a whole path) */
    handle: (req: http.IncomingMessage, res: http.ServerResponse, rest: string) => void;
}

/** The first route that takes this method and path (without its query), or undefined. */
export function findRoute(
    routes: readonly Route[],
    method: string | undefined,
    pathname: string,
): { route: Route; rest: string } | undefined {
    for (const route of routes) {
        if (route.method !== undefined && route.method !== method) continue;
        const matches = route.prefix ? pathname.startsWith(route.path) : pathname === route.path;
        if (matches) return { route, rest: pathname.slice(route.path.length) };
    }
    return undefined;
}
