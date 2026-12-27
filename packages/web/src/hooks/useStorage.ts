import { useEffect, useState } from 'react';
import { StorageResponseSchema, guard, type StorageResponse } from '@gameslate/sdk';

export const STORAGE_UNREAD = "The PC's storage couldn't be read.";

/** The PC's answer to GET /api/storage, read once when the page opens (SETTINGS-414): the data
 * until it answers is null, and a failure is said, never a size made up. */
export function useStorage(): { data: StorageResponse | null; error: string | null } {
    const [data, setData] = useState<StorageResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let stopped = false;
        fetch('/api/storage', { cache: 'no-store' })
            .then(async r => {
                guard(r.ok, `HTTP ${r.status}`);
                const parsed = StorageResponseSchema.parse(await r.json());
                if (!stopped) setData(parsed);
            })
            .catch((e: unknown) => {
                console.warn('[storage]', e);
                if (!stopped) setError(STORAGE_UNREAD);
            });
        return () => {
            stopped = true;
        };
    }, []);
    return { data, error };
}
