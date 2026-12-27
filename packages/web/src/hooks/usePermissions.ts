import { useCallback, useEffect, useState } from 'react';
import { guard } from '@gameslate/sdk';
import {
    PermissionsListingSchema,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { CHANGED } from './usePlugins.js';

/*
 * The PC's permissions as the Permissions page shows them (SETTINGS-394, 398): read when the page
 * opens, after each change and when another part of Settings changed the PC's plugins. A change
 * is posted and the page shows the list the PC answers with, never what was asked.
 */

/** One change: a main or live switch, a folder's, or a game's Remove. */
export type PermissionChange =
    | { route: 'read' | 'live'; gameId: string; on: boolean }
    | { route: 'folder'; gameId: string; folder: string; on: boolean }
    | { route: 'remove'; gameId: string };

export interface PermissionsApi {
    data: PermissionsListing | null;
    /** the PC's reason for the last read or change that failed, or null */
    error: string | null;
    /** posts a change; its refusal lands in `error`, so nothing is thrown to the press */
    change: (change: PermissionChange) => void;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function readReason(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const reason = typeof body === 'object' && body !== null && 'error' in body ? body.error : '';
    return typeof reason === 'string' && reason !== '' ? reason : `HTTP ${resp.status}`;
}

/** `open`: the page is shown. The list is paired-only, so nothing is asked of the PC before. */
export function usePermissions(open: boolean): PermissionsApi {
    const [data, setData] = useState<PermissionsListing | null>(null);
    const [error, setError] = useState<string | null>(null);

    const read = useCallback(async (url: string, init?: RequestInit) => {
        const resp = await fetch(url, { cache: 'no-store', ...init });
        const reason = resp.ok ? '' : await readReason(resp);
        guard(resp.ok, () => reason);
        setData(PermissionsListingSchema.parse(await resp.json()));
    }, []);

    const refresh = useCallback(() => {
        read('/api/permissions').then(
            () => setError(null),
            (e: unknown) => setError(errorText(e)),
        );
    }, [read]);

    useEffect(() => {
        if (!open) return undefined;
        refresh();
        window.addEventListener(CHANGED, refresh);
        return () => window.removeEventListener(CHANGED, refresh);
    }, [open, refresh]);

    const change = useCallback(
        ({ route, ...body }: PermissionChange) => {
            read(`/api/permissions/${route}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            }).then(
                () => {
                    setError(null);
                    /* the plugins' own list carries the game's `blocked`: tell its readers */
                    guard(
                        window.dispatchEvent(new Event(CHANGED)),
                        'the change event was cancelled',
                    );
                },
                (e: unknown) => {
                    /* the PC's reason is written on the page; the list is read again so what
                     * shows is what the PC holds, and a good read leaves the reason standing */
                    setError(errorText(e));
                    read('/api/permissions').then(undefined, (f: unknown) =>
                        setError(errorText(f)),
                    );
                },
            );
        },
        [read],
    );

    return { data, error, change };
}
