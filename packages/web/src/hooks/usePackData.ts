import { useEffect, useState } from 'react';
import { ServedPackDataSchema, type ServedPackData } from '@gameslate/sdk';

/*
 * The current game's pack (catalogue, pin categories, world scale), served by the daemon from the
 * plugin that covers the game. A game no plugin covers has none, which is normal: the app shows
 * its registry map only.
 */

export async function fetchPackData(gameId: string): Promise<ServedPackData | null> {
    const resp = await fetch(`/api/packs/${encodeURIComponent(gameId)}`, { cache: 'no-cache' });
    if (resp.status === 404) return null;
    if (!resp.ok) throw new Error(`pack ${gameId}: HTTP ${resp.status}`);
    const parsed = ServedPackDataSchema.safeParse(await resp.json());
    if (!parsed.success)
        throw new Error(`pack ${gameId} fails its schema: ${parsed.error.message}`);
    return parsed.data;
}

/** The pack for `gameId`, or undefined while loading, without one, or if it couldn't be fetched. */
export function usePackData(gameId: string | null, syncTick: number): ServedPackData | undefined {
    const [loaded, setLoaded] = useState<ServedPackData | null>(null);
    useEffect(() => {
        if (!gameId) return;
        let cancelled = false;
        fetchPackData(gameId).then(
            pack => {
                if (!cancelled) setLoaded(pack);
            },
            (e: unknown) => {
                /* the daemon validated it at load, so this is a broken install: say so */
                console.error('[gameslate]', e);
                if (!cancelled) setLoaded(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [gameId, syncTick]);
    return loaded && loaded.id === gameId ? loaded : undefined;
}
