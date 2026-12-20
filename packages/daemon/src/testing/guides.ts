import type { HttpContext } from '../http/http-routes.js';

/** The guides part of an `HttpContext` for a test that isn't about guides: no routes, no frames. */
export const noGuides: HttpContext['guides'] = {
    routes: () => [],
    frameOrigins: () => [],
};
