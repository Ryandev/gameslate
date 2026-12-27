import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { guard } from '@gameslate/sdk';

/*
 * Whom the player said "Not now" to, to "Build the maps for <game>?" (docs/specs/first-run.md,
 * FIRSTRUN-12): the PC keeps it, by the game's id and its plugin's id, so the question is not asked
 * again by itself, a restart included. Any screen reads it; a screen that may change plugins
 * answers.
 */

const ListSchema = z.object({
    declined: z.array(z.object({ gameId: z.string(), pluginId: z.string() })),
});
export type Declined = z.infer<typeof ListSchema>['declined'][number];

export interface BuildQuestionMemory {
    /** null until the PC has said */
    declined: readonly Declined[] | null;
    /** remembers a not now (true) or forgets it (false); throws the PC's reason */
    set: (gameId: string, pluginId: string, declined: boolean) => Promise<void>;
}

const URL = '/api/build-question';

async function take(resp: Response): Promise<readonly Declined[]> {
    const body: unknown = await resp.json().catch(() => null);
    const said = body && typeof body === 'object' && 'error' in body ? String(body.error) : '';
    guard(resp.ok, () => said || `HTTP ${resp.status}`);
    return ListSchema.parse(body).declined;
}

/** `wanted`: the question could be asked, so the PC is asked who was told not now. */
export function useBuildQuestionMemory(wanted: boolean): BuildQuestionMemory {
    const [declined, setDeclined] = useState<readonly Declined[] | null>(null);
    useEffect(() => {
        if (!wanted) return undefined;
        let stopped = false;
        fetch(URL, { cache: 'no-store' })
            .then(take)
            .then(list => {
                if (!stopped) setDeclined(list);
            })
            .catch((e: unknown) => {
                /* Recovered: without the PC's memory the question is not asked (null), never asked
                 * again by guesswork */
                console.warn('[build question]', e);
            });
        return () => {
            stopped = true;
        };
    }, [wanted]);
    const set = useCallback(async (gameId: string, pluginId: string, answer: boolean) => {
        const resp = await fetch(URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gameId, pluginId, declined: answer }),
        });
        setDeclined(await take(resp));
    }, []);
    return { declined, set };
}
