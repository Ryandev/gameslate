import { useEffect, useState } from 'react';
import {
    ServedPackDataSchema,
    guard,
    resolveNamedConditions,
    type ServedPackData,
} from '@gameslate/sdk';

/*
 * The current game's pack (catalogue, pin categories, world scale), served by the daemon from the
 * plugin that covers the game. A game no plugin covers has none, which is normal: the app shows
 * its registry map only. A pack that couldn't be fetched or fails its schema is an error the app
 * shows, not a game without a pack.
 */

/* The parsed pack of each game and the ETag it came with (PACKXFER-03): a response with that same
 * ETag (a 304 the browser's cache turned into a 200 too) is not read, parsed or checked again. */
const kept = new Map<string, { etag: string; pack: ServedPackData }>();

/** Forgets every kept pack (a test starts from nothing). */
export const forgetKeptPacks = (): void => kept.clear();

export async function fetchPackData(gameId: string): Promise<ServedPackData | null> {
    const resp = await fetch(`/api/packs/${encodeURIComponent(gameId)}`, { cache: 'no-cache' });
    if (resp.status === 404) {
        kept.delete(gameId);
        return null;
    }
    guard(resp.ok, `pack ${gameId}: HTTP ${resp.status}`);
    const etag = resp.headers.get('ETag');
    const before = kept.get(gameId);
    if (etag !== null && before?.etag === etag) {
        /* the body is not wanted: let the connection go */
        await resp.body?.cancel();
        return before.pack;
    }
    kept.delete(gameId);
    const parsed = ServedPackDataSchema.safeParse(await resp.json());
    guard(parsed.success, () => `pack ${gameId} fails its schema: ${parsed.error?.message}`);
    /* the pack is served short, its names resolved once here: nothing after reads a `{ ref }` */
    const { data } = parsed;
    const pack = { ...data, catalogue: resolveNamedConditions(data.catalogue) };
    if (etag !== null) kept.set(gameId, { etag, pack });
    return pack;
}

export interface PackLoad {
    /** undefined while loading, without a pack, or when it couldn't be fetched */
    pack: ServedPackData | undefined;
    /** why the pack couldn't be fetched, or null */
    error: string | null;
    /** this game's pack has not answered yet (a re-sync of the same game keeps the one it had,
     * and is not loading): the panels that read it say so (SHELL-30) */
    loading: boolean;
}

type Loaded = { gameId: string; pack: ServedPackData | null; error: string | null };

/** The pack for `gameId`, and why it couldn't be fetched when it couldn't. */
export function usePackData(gameId: string | null, syncTick: number): PackLoad {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    useEffect(() => {
        if (!gameId) return;
        let cancelled = false;
        fetchPackData(gameId).then(
            pack => {
                if (!cancelled) setLoaded({ gameId, pack, error: null });
            },
            (e: unknown) => {
                console.error('[gameslate]', e);
                const error = e instanceof Error ? e.message : String(e);
                if (!cancelled) setLoaded({ gameId, pack: null, error });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [gameId, syncTick]);
    if (!loaded || loaded.gameId !== gameId)
        return { pack: undefined, error: null, loading: gameId !== null };
    return { pack: loaded.pack ?? undefined, error: loaded.error, loading: false };
}
