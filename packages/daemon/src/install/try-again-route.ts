import createDebug from 'debug';
import { z } from 'zod';
import { PluginIdSchema } from '@gameslate/sdk';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from '../network/access.js';
import { ONLY_PC } from '../pairing/pairing.js';
import type { FirstStartInstall } from './first-start.js';

/*
 * `POST /api/plugins/try-again { pluginId }`: "Try again" at a plugin the installer chose and
 * GameSlate has not installed yet (PLUGINS-65, 66). It starts the plugin's waits over and tries
 * it at once. Only GameSlate on the PC itself may ask (PAIRING-10, 43): the choice is the PC's.
 * Answers `{ outcome }`, one of installed, here, waits, network, failed, and `{ reason }` in the
 * core's words when it did not install.
 */

const log = createDebug('gameslate:install');

export const TRY_AGAIN_PATH = '/api/plugins/try-again';
const MAX_BODY_CHARS = 1000;

export function tryAgainRoute(firstStart: Pick<FirstStartInstall, 'tryAgain'>): Route {
    return {
        method: 'POST',
        path: TRY_AGAIN_PATH,
        who: 'pc',
        handle: (req, res) => {
            const reply = (status: number, body: unknown) => {
                /* a reply already sent can't be answered again */
                if (res.headersSent) return;
                res.writeHead(status, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                });
                res.end(JSON.stringify(body));
            };
            const failed = (e: unknown) => {
                log('try again: %s', e instanceof Error ? e.message : String(e));
                reply(500, { error: 'it could not be tried' });
            };
            /* `who` refused it already in the daemon; kept so a server that skips the gate (a
             * test's) still can't be driven from another site or device */
            if (!fromOwnPage(req)) return reply(403, { error: CROSS_ORIGIN });
            if (!isThisComputer(req)) return reply(403, { error: ONLY_PC });
            /* every outcome is answered below; the last .catch answers the rest */
            void readRequestBody(req, MAX_BODY_CHARS)
                .then(async body => {
                    if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                    let parsed: unknown;
                    try {
                        parsed = body.text ? JSON.parse(body.text) : {};
                    } catch {
                        /* Recovered: a body that is not JSON is answered with 400 */
                        return reply(400, { error: 'the body is not JSON' });
                    }
                    const asked = z.object({ pluginId: PluginIdSchema }).safeParse(parsed);
                    if (!asked.success) return reply(400, { error: 'say which plugin' });
                    try {
                        const result = await firstStart.tryAgain(asked.data.pluginId);
                        if (result.kind === 'not-wanted') {
                            return reply(409, { error: result.reason });
                        }
                        if (result.kind === 'busy') {
                            return reply(409, { error: 'it is being installed now' });
                        }
                        if (result.kind === 'stopped') {
                            return reply(409, { error: 'GameSlate is stopping' });
                        }
                        return reply(200, {
                            outcome: result.kind,
                            reason: 'reason' in result ? result.reason : null,
                        });
                    } catch (e) {
                        /* Reported: answers 500 in fixed words; the detail is in the debug log */
                        return failed(e);
                    }
                })
                .catch(failed);
        },
    };
}
