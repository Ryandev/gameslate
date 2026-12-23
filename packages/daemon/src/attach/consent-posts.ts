import { ConsentAnswerSchema } from './consent-messages.js';
import type { ConsentDesk } from './consent-desk.js';

/* The answer route of the first-time prompt (SETTINGS-107); who may post it is route-levels.test.ts.
 * Answers the reason it wasn't taken, or null. Absent a desk, there is no route. */
export function consentPosts(
    desk: Pick<ConsentDesk, 'answer'> | undefined,
): Record<string, (body: unknown) => string | null> {
    if (!desk) return {};
    return {
        '/api/plugins/consent': body => {
            const r = ConsentAnswerSchema.parse(body);
            return desk.answer(r.promptId, r.answer);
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
