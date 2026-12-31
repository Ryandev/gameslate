import type http from 'node:http';
import { z } from 'zod';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from '../http/routes.js';
import { MAX_GAME_ID } from './reading-blocks-file.js';
import { GAME_UNKNOWN, NOT_OFFERED, type PermissionWriter } from './permission-writes.js';
import type { PermissionsListing } from './permission-view.js';

/*
 * The routes the Permissions page uses (docs/specs/settings.md, SETTINGS-278 to 280): all `paired`
 * (route-levels.test.ts), each taking the id of a game a loaded plugin offers, never a path or a
 * plugin id, and each ending in the one write function. The old routes stay beside them
 * (SETTINGS-281).
 */

const MAX_BODY_CHARS = 2000;
const MAX_FOLDER = 400;

const gameId = z.string().min(1).max(MAX_GAME_ID);
const SwitchSchema = z.object({ gameId, on: z.boolean() }).strict();
const FolderSwitchSchema = z
    .object({ gameId, folder: z.string().min(1).max(MAX_FOLDER), on: z.boolean() })
    .strict();
const RemoveSchema = z.object({ gameId }).strict();

export interface PermissionRoutesDeps {
    writer: Pick<PermissionWriter, 'setRead' | 'setLive' | 'setFolder' | 'remove'>;
    /** whether a loaded plugin offers the game (an unknown one answers 404, nothing written) */
    known: (gameId: string) => boolean;
    /** made from a look at the disk, so it is waited for */
    listing: () => Promise<PermissionsListing>;
    log: (line: string) => void;
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

/* a refusal about a game nobody offers is 404; every other reason a change was refused is 409 */
const refusalStatus = (reason: string): number =>
    reason === NOT_OFFERED || reason === GAME_UNKNOWN ? 404 : 409;

function post(
    deps: PermissionRoutesDeps,
    path: string,
    act: (body: unknown) => string | null,
): Route {
    return {
        method: 'POST',
        path,
        who: 'paired',
        handle: (req, res) => {
            if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
            /* the answer is sent from inside; a body that never arrives is answered by abortedBody */
            void readRequestBody(req, MAX_BODY_CHARS).then(async body => {
                if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
                let parsed = false;
                try {
                    const json: unknown = body.text ? JSON.parse(body.text) : {};
                    parsed = true;
                    const refused = act(json);
                    if (refused !== null)
                        return reply(res, refusalStatus(refused), { error: refused });
                    /* the change is kept; the list is made from the look, which may take a while */
                    const listing = await deps.listing().catch((e: unknown) => {
                        /* Reported: answers 500 and logs it; the change stays kept and the page's next poll looks again */
                        deps.log(
                            `[permissions] the list: ${e instanceof Error ? e.message : String(e)}`,
                        );
                        return null;
                    });
                    if (res.destroyed) return;
                    if (listing === null)
                        return reply(res, 500, { error: "Mabel couldn't list the permissions" });
                    reply(res, 200, listing);
                } catch (e) {
                    /* Reported: a body that isn't JSON or fails its schema answers 400; a fault after
                     * that is logged without the body and answers 500 */
                    const fault = parsed && !(e instanceof z.ZodError);
                    /* a fixed line: the error's own text can hold a path */
                    if (fault) deps.log('[permissions] a change failed unexpectedly');
                    reply(res, fault ? 500 : 400, { error: fault ? 'not kept' : 'bad request' });
                }
            }, abortedBody(res));
        },
    };
}

export function permissionRoutes(deps: PermissionRoutesDeps): Route[] {
    const { writer } = deps;
    return [
        {
            method: 'GET',
            path: '/api/permissions',
            who: 'paired',
            handle: (_req, res) => {
                /* both ends answer, so there is nothing left to wait for */
                void deps.listing().then(
                    body => {
                        /* the page went away meanwhile: nobody to answer */
                        if (!res.destroyed) reply(res, 200, body);
                    },
                    (e: unknown) => {
                        /* Reported: answers 500 and logs it; the page's next poll looks again */
                        deps.log(
                            `[permissions] the list: ${e instanceof Error ? e.message : String(e)}`,
                        );
                        if (!res.destroyed)
                            reply(res, 500, { error: "Mabel couldn't list the permissions" });
                    },
                );
            },
        },
        post(deps, '/api/permissions/read', body => {
            const r = SwitchSchema.parse(body);
            return deps.known(r.gameId) ? writer.setRead(r.gameId, r.on) : GAME_UNKNOWN;
        }),
        post(deps, '/api/permissions/live', body => {
            const r = SwitchSchema.parse(body);
            return writer.setLive(r.gameId, r.on);
        }),
        post(deps, '/api/permissions/folder', body => {
            const r = FolderSwitchSchema.parse(body);
            return writer.setFolder(r.gameId, r.folder, r.on);
        }),
        post(deps, '/api/permissions/remove', body => {
            const r = RemoveSchema.parse(body);
            return writer.remove(r.gameId);
        }),
    ];
}
