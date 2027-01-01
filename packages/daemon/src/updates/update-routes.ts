import type http from 'node:http';
import type { z } from 'zod';
import {
    EmptyBodySchema,
    UpdateAcceptBodySchema,
    UpdateSwitchBodySchema,
    type UpdatesResponse,
} from '@mabelguide/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import type { SettingsUpdater } from './settings-updater.js';

/*
 * Settings → Updates (docs/specs/updates.md, UPDATES-18), from Mabel's own page only (the
 * request handler checks the Host first, `allowsHost`):
 *   GET  /api/updates                              what the updater shows
 *   POST /api/updates/switch   { on }              the Updates switch
 *   POST /api/updates/check    {}                  Check now
 *   POST /api/updates/install  {}                  Install now
 *   POST /api/updates/accept   { manifestSha256 }  yes to what that release's plugins ask for
 * None takes a URL, a path, a version or text. Outside the tester's build there is no updater:
 * the GET says so and the POSTs are refused.
 */

const MAX_BODY_CHARS = 200;

type Action<T> = {
    schema: z.ZodType<T, z.ZodTypeDef, unknown>;
    run: (u: SettingsUpdater, body: T) => void | Promise<void>;
};

export class UpdateRoutes {
    constructor(private readonly updater: SettingsUpdater | null) {}

    /** What GET /api/updates answers. */
    view(): UpdatesResponse {
        return this.updater ? this.updater.view() : { updater: false };
    }

    routes(): Route[] {
        const post = <T>(path: string, action: Action<T>): Route => ({
            method: 'POST',
            path,
            who: 'paired',
            handle: (req, res) => this.answer(req, res, action),
        });
        return [
            {
                method: 'GET',
                path: '/api/updates',
                who: 'paired',
                handle: (req, res) => this.answer(req, res, null),
            },
            post('/api/updates/switch', {
                schema: UpdateSwitchBodySchema,
                run: (u, b) => u.setOn(b.on),
            }),
            post('/api/updates/check', { schema: EmptyBodySchema, run: u => u.checkNow() }),
            post('/api/updates/install', { schema: EmptyBodySchema, run: u => u.installNow() }),
            post('/api/updates/accept', {
                schema: UpdateAcceptBodySchema,
                run: (u, b) => u.accept(b.manifestSha256),
            }),
        ];
    }

    private answer<T>(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        action: Action<T> | null,
    ): void {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (!fromOwnPage(req)) return reply(403, { error: CROSS_ORIGIN });
        if (!action) return reply(200, this.view());
        const updater = this.updater;
        if (!updater) return reply(404, { error: 'no updater in this build' });
        /* the updater's own words ("this build has no update key"), never a download's text */
        const why = updater.refusedWhy();
        if (why) return reply(409, { error: `updates are off: ${why}` });
        void readRequestBody(req, MAX_BODY_CHARS).then(
            body => {
                if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                let parsed: unknown;
                try {
                    parsed = JSON.parse(body.text || '{}');
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return reply(400, { error: 'the body is not JSON' });
                }
                const checked = action.schema.safeParse(parsed);
                if (!checked.success) return reply(400, { error: 'invalid body' });
                /* a check runs on after the answer, which says "checking"; how it ended is the
                 * next GET's status */
                let started: void | Promise<void>;
                try {
                    started = action.run(updater, checked.data);
                } catch (e) {
                    /* Reported: the switch's record, or the staged build it removes, couldn't be written:
                     * said in the window */
                    console.error('[updates]', e);
                    return reply(500, { error: "the switch couldn't be saved" });
                }
                if (started) started.catch((e: unknown) => console.error('[updates]', e));
                reply(200, this.view());
            },
            () => reply(400, { error: 'the body could not be read' }),
        );
    }
}
