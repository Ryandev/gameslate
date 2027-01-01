import type http from 'node:http';
import { EmptyBodySchema, type RestartResponse } from '@mabelguide/sdk';
import { RESTART_REFUSALS, type MabelStop } from '../cli/stop.js';
import { readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from './routes.js';

/*
 * Settings → Danger zone → Restart Mabel (docs/specs/steam-entry.md, STEAMENTRY-10, 29 to 32), from
 * Mabel's own page only (the request handler checks the Host first):
 *   GET  /api/restart      whether it is offered here
 *   POST /api/restart  {}  ends Mabel with the status it is started again on, once it has answered
 * It starts no program and signals nothing: what started Mabel starts it again.
 */

const MAX_BODY_CHARS = 100;

/** What the routes ask of the stop (stop.ts). */
export type RestartControl = Pick<MabelStop, 'offered' | 'restart'>;

/** Before the stop is wired, and where nothing starts Mabel again. */
export const NO_RESTART: RestartControl = {
    offered: false,
    restart: () => Promise.resolve('not-offered'),
};

export function restartRoutes(control: RestartControl): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/restart',
            who: 'paired',
            handle: (req, res) => {
                if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                reply(res, 200, { offered: control.offered } satisfies RestartResponse);
            },
        },
        {
            method: 'POST',
            path: '/api/restart',
            who: 'primary',
            handle: (req, res) => {
                /* nothing to await: every way it can end is answered in it */
                void answerPost(control, req, res);
            },
        },
    ];
}

async function answerPost(
    control: RestartControl,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): Promise<void> {
    if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? ''))
        return reply(res, 415, { error: 'the body must be JSON' });
    if (!(await isEmptyObject(req))) return reply(res, 400, { error: 'invalid body' });
    const refused = await control.restart();
    if (refused === null) return reply(res, 200, { restarting: true });
    reply(res, 409, { error: RESTART_REFUSALS[refused] });
}

/* `{}` and nothing else: the press says all there is to say */
async function isEmptyObject(req: http.IncomingMessage): Promise<boolean> {
    try {
        const body = await readRequestBody(req, MAX_BODY_CHARS);
        return body.kind === 'text' && EmptyBodySchema.safeParse(JSON.parse(body.text)).success;
    } catch {
        /* Recovered: a body that couldn't be read, or isn't JSON, is not `{}`: answered 400 */
        return false;
    }
}

function reply(res: http.ServerResponse, status: number, body: object): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
