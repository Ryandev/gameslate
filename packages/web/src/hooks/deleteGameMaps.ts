import { z } from 'zod';
import { guard } from '@mabelguide/sdk';
import { CHANGED } from './usePlugins.js';

/* The one request that deletes a game's built maps (SETTINGS-690, 699): the game's id, never a path. */

/* `leftover`: the maps went, but a folder of them couldn't be removed all the way yet (SETTINGS-722) */
const AnswerSchema = z.object({
    freedBytes: z.number().int().nonnegative(),
    leftover: z.literal(true).optional(),
});

async function reasonOf(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const said = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
    return typeof said === 'string' && said !== '' ? said : `HTTP ${resp.status}`;
}

/** Deletes `gameId`'s built maps on the PC and says every reader of its plugins to read again;
 * resolves with the bytes freed and whether files are left to remove, and throws the PC's reason
 * when it didn't. */
export async function deleteGameMaps(
    gameId: string,
): Promise<{ freedBytes: number; leftover: boolean }> {
    const resp = await fetch('/api/maps/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId }),
    });
    const failure = resp.ok ? '' : await reasonOf(resp);
    guard(resp.ok, () => failure);
    const { freedBytes, leftover } = AnswerSchema.parse(await resp.json());
    guard(window.dispatchEvent(new Event(CHANGED)), 'the change event was cancelled');
    return { freedBytes, leftover: leftover === true };
}
