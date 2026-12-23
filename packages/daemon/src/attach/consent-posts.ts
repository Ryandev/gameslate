import { ConsentAnswerSchema, ConsentForgetSchema } from './consent-messages.js';
import type { Route } from '../http/routes.js';
import type { ConsentDesk } from './consent-desk.js';

/* The answer route of the first-time prompt (SETTINGS-107); who may post it is route-levels.test.ts.
 * Answers the reason it wasn't taken, or null. Absent a desk, there is no route. */
export function consentPosts(
    desk: Pick<ConsentDesk, 'answer' | 'forget'> | undefined,
): Record<string, (body: unknown) => string | null> {
    if (!desk) return {};
    return {
        '/api/plugins/consent': body => {
            const r = ConsentAnswerSchema.parse(body);
            return desk.answer(r.promptId, r.answer);
        },
        /* SETTINGS-119: the answer is asked for again; who may post it is route-levels.test.ts */
        '/api/plugins/consent-forget': body => {
            const r = ConsentForgetSchema.parse(body);
            return desk.forget(r.pluginId, r.gameId);
        },
    };
}

/** Why a map build for the game may not start: its plugin's reading is paused (SETTINGS-113). */
export const pausedProblem = (
    desk: Pick<ConsentDesk, 'mapBuildPaused'> | undefined,
    gameId: string,
): string | null =>
    desk?.mapBuildPaused(gameId)
        ? 'reading is paused until you decide what its plugin may read (Settings → Plugins)'
        : null;

/** What the player answered, for Settings to list (SETTINGS-119): only a screen that may change
 * settings (the answers are the daemon's own, SETTINGS-118). Absent a desk, there is no route. */
export function consentRoutes(desk: Pick<ConsentDesk, 'answers'> | undefined): Route[] {
    if (!desk) return [];
    return [
        {
            method: 'GET',
            path: '/api/plugins/answers',
            who: 'paired',
            handle: (_req, res) => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                });
                res.end(JSON.stringify(desk.answers()));
            },
        },
    ];
}
