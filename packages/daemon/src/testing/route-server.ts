import http from 'node:http';
import { findRoute, type Route } from '../http/routes.js';

/** A server answering by `routes` alone (404 for anything else): one module's routes, tested
 * without the daemon around them. It applies no route's `who`: every request is answered as
 * the PC would be. Who may use a route is tested through `handleHttp` (route-levels.test.ts). */
export function routeServer(routes: readonly Route[]): http.Server {
    return http.createServer((req, res) => {
        const found = findRoute(routes, req.method, (req.url ?? '/').split('?')[0] ?? '/');
        if (found) found.route.handle(req, res, found.rest);
        else res.writeHead(404).end();
    });
}
