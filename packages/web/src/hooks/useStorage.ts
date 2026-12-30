import { useCallback, useEffect, useState } from 'react';
import { StorageResponseSchema, guard, type StorageResponse } from '@mabelguide/sdk';

export const STORAGE_UNREAD = "The PC's storage couldn't be read.";

/** The PC's answer to GET /api/storage, read when the page opens (SETTINGS-414) and again when
 * `reload` is called (after a delete of maps, SETTINGS-698): the data until it answers is null,
 * and a failure is said, never a size made up. */
export function useStorage(): {
    data: StorageResponse | null;
    error: string | null;
    reload: () => void;
} {
    const [data, setData] = useState<StorageResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [round, setRound] = useState(0);
    useEffect(() => {
        let stopped = false;
        fetch('/api/storage', { cache: 'no-store' })
            .then(async r => {
                guard(r.ok, `HTTP ${r.status}`);
                const parsed = StorageResponseSchema.parse(await r.json());
                if (stopped) return;
                setData(parsed);
                setError(null);
            })
            .catch((e: unknown) => {
                console.warn('[storage]', e);
                if (!stopped) setError(STORAGE_UNREAD);
            });
        return () => {
            stopped = true;
        };
    }, [round]);
    const reload = useCallback(() => setRound(n => n + 1), []);
    return { data, error, reload };
}
