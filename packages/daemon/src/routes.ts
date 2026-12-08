import type http from 'node:http';

/* The daemon's HTTP routes are one table (http-routes.ts `routesFor`): each module contributes its
 * own entries, so a new route is an entry in its module, not a branch in the request handler. */

export type RouteMethod = 'GET' | 'POST' | 'OPTIONS';

export interface Route {
    /** absent: any method */
    method?: RouteMethod;
    /** the whole path, or with `prefix` how it starts */
    path: string;
    prefix?: boolean;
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
