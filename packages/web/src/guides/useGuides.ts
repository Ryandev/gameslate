import { useCallback, useEffect, useState } from 'react';
import { GuideSchema, GuidesReplySchema, type Guide } from './guides.js';
import { z } from 'zod';

export interface GuidesApi {
    /** this game's guides, in the order saved; empty until the PC answers */
    guides: Guide[];
    /** why the last change failed, in the PC's words */
    error: string | null;
    /** saves a guide; resolves to the saved guide, or null with `error` set */
    add: (url: string, name: string) => Promise<Guide | null>;
    remove: (id: string) => Promise<void>;
}

const AddedSchema = z.object({ guide: GuideSchema, guides: GuidesReplySchema.shape.guides });

async function ask(url: string, body?: object): Promise<unknown> {
    const res = await fetch(
        url,
        body === undefined
            ? { cache: 'no-store' }
            : {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(body),
              },
    );
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
        const reason =
            json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
                ? json.error
                : `HTTP ${res.status}`;
        throw new Error(reason);
    }
    return json;
}

/** The guides saved for `gameId` (null: no game, so none), read from the PC (GUIDES-10). */
export function useGuides(gameId: string | null): GuidesApi {
    const [all, setAll] = useState<Record<string, Guide[]>>({});
    const [error, setError] = useState<string | null>(null);
    const fail = useCallback((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
    }, []);

    useEffect(() => {
        let live = true;
        ask('/api/guides')
            .then(json => {
                if (live) setAll(GuidesReplySchema.parse(json).guides);
            })
            .catch((e: unknown) => {
                if (live) fail(e);
            });
        return () => {
            live = false;
        };
    }, [fail]);

    return {
        guides: gameId === null ? [] : (all[gameId] ?? []),
        error,
        add: async (url, name) => {
            if (gameId === null) return null;
            try {
                const done = AddedSchema.parse(
                    await ask('/api/guides', { gameId, url, ...(name.trim() ? { name } : {}) }),
                );
                setAll(done.guides);
                setError(null);
                return done.guide;
            } catch (e) {
                fail(e);
                return null;
            }
        },
        remove: async id => {
            if (gameId === null) return;
            try {
                setAll(
                    GuidesReplySchema.parse(await ask('/api/guides/remove', { gameId, id })).guides,
                );
                setError(null);
            } catch (e) {
                fail(e);
            }
        },
    };
}
