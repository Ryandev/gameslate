import type http from 'node:http';
import { z } from 'zod';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { PluginControl } from '../plugins/control.js';
import { deleteMaps, type DeleteMapsDeps } from '../plugins/delete-maps.js';
import type { Route } from './routes.js';
import { forgetStorage } from './storage-routes.js';

/*
 * POST /api/maps/delete (SETTINGS-690 to 695): removes one game's built maps. For a paired device
 * or the PC. The body names a game by its id; the answer is a number and fixed words, never a path.
 */

export interface MapsDeleteRouteDeps extends DeleteMapsDeps {
    log: (line: string) => void;
}

/** What a delete asks of the plugin control: where maps are, the running build, the installed asset
 * code, and what changes for screens and for Storage once it worked. */
export function mapsDeleteDepsOf(control: PluginControl): MapsDeleteRouteDeps {
    return {
        mapsDir: control.opts.localAssetsDir,
        begin: gameId => control.deleting.claim(gameId, control.currentJob()),
        installedCode: gameId => control.loadedPlugins().assets.get(gameId)?.assetCode ?? null,
        onDeleted: gameId => {
            forgetStorage();
            /* before it is announced: a screen asks for the list at once (SETTINGS-853) */
            control.looks.invalidate();
            control.opts.onAssetsUpdated(gameId);
        },
        log: control.opts.log,
    };
}

const MAX_BODY_CHARS = 2000;
const BodySchema = z.object({ gameId: z.string().min(1).max(200) }).strict();

const REFUSALS = {
    'not-an-id': [400, 'that is not a game id'],
    'nothing-built': [404, 'no maps are built for that game'],
    building: [409, 'the maps for that game are being built'],
    deleting: [409, 'the maps for that game are already being deleted'],
    'not-a-folder': [409, "that game's maps folder isn't a plain folder, so GameSlate leaves it"],
} as const;

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

function parseBody(text: string): z.infer<typeof BodySchema> | null {
    try {
        return BodySchema.parse(JSON.parse(text));
    } catch {
        /* Recovered: a body that isn't JSON or isn't a game id is the caller's mistake, answered 400 */
        return null;
    }
}

async function answer(
    deps: MapsDeleteRouteDeps,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): Promise<void> {
    const body = await readRequestBody(req, MAX_BODY_CHARS);
    if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
    const asked = parseBody(body.text);
    if (asked === null) return reply(res, 400, { error: 'send the id of a game' });
    try {
        const done = await deleteMaps(deps, asked.gameId);
        if (done.kind !== 'deleted') {
            const [status, error] = REFUSALS[done.kind];
            return reply(res, status, { error });
        }
        reply(
            res,
            200,
            done.leftover === true
                ? { freedBytes: done.freedBytes, leftover: true }
                : { freedBytes: done.freedBytes },
        );
    } catch (e) {
        /* Reported: answers 500 in fixed words (the error's text holds paths) and logs it */
        deps.log(`[maps] could not delete ${asked.gameId}'s maps: ${String(e)}`);
        reply(res, 500, { error: "the PC couldn't delete those maps" });
    }
}

export function mapsDeleteRoutes(deps: MapsDeleteRouteDeps): Route[] {
    return [
        {
            method: 'POST',
            path: '/api/maps/delete',
            who: 'paired',
            handle: (req, res) => {
                if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                answer(deps, req, res).catch(abortedBody(res));
            },
        },
    ];
}
