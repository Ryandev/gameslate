import { useCallback, useEffect, useRef, useState } from 'react';
import { guard } from '@gameslate/sdk';
import {
    PermissionsListingSchema,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { CHANGED } from './usePlugins.js';

/*
 * The PC's permissions as the Permissions page shows them (SETTINGS-394, 398): read when the page
 * opens, every few seconds while it is open (another device may change the PC), after each change
 * and when another part of Settings changed the PC's plugins. A change
 * is posted and the page shows the list the PC answers with, never what was asked.
 */

/** One change: a main or live switch, a folder's, or a game's Remove. */
export type PermissionChange =
    | { route: 'read' | 'live'; gameId: string; on: boolean }
    | { route: 'folder'; gameId: string; folder: string; on: boolean }
    | { route: 'remove'; gameId: string };

export interface PermissionsApi {
    data: PermissionsListing | null;
    /** the PC's reason for the last change that failed, else for the last read that failed, or null */
    error: string | null;
    /** the last read failed: what shows may no longer be what the PC holds, so it is not pressable */
    stale: boolean;
    /** posts a change; its refusal lands in `error`, so nothing is thrown to the press */
    change: (change: PermissionChange) => void;
}

const POLL_MS = 5000;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function readReason(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const reason = typeof body === 'object' && body !== null && 'error' in body ? body.error : '';
    return typeof reason === 'string' && reason !== '' ? reason : `HTTP ${resp.status}`;
}

/** `open`: the page is shown and this screen may ask. The list is paired-only, so nothing is asked
 * of the PC before. */
export function usePermissions(open: boolean): PermissionsApi {
    const [data, setData] = useState<PermissionsListing | null>(null);
    /* a failed read clears with the next good one; a refusal stays until the next change (a good
     * poll must not wipe the reason the player was just given) */
    const [readError, setReadError] = useState<string | null>(null);
    const [changeError, setChangeError] = useState<string | null>(null);
    /* counts the changes begun and ended: a read that began before one may hold the list from
     * before it, and is dropped */
    const changes = useRef(0);

    const fetchList = useCallback(async (url: string, init?: RequestInit) => {
        const resp = await fetch(url, { cache: 'no-store', ...init });
        const reason = resp.ok ? '' : await readReason(resp);
        guard(resp.ok, () => reason);
        return PermissionsListingSchema.parse(await resp.json());
    }, []);

    const read = useCallback(async () => {
        const began = changes.current;
        const list = await fetchList('/api/permissions');
        if (began === changes.current) setData(list);
    }, [fetchList]);

    useEffect(() => {
        if (!open) return undefined;
        let stopped = false;
        const tick = () =>
            read().then(
                () => !stopped && setReadError(null),
                (e: unknown) => !stopped && setReadError(errorText(e)),
            );
        /* tick() answers its own failure (readError), so its result is not kept */
        void tick();
        /* each poll answers its own failure too (readError) */
        const timer = window.setInterval(() => void tick(), POLL_MS);
        /* as the first read: tick() answers its own failure */
        const onChanged = () => void tick();
        window.addEventListener(CHANGED, onChanged);
        return () => {
            stopped = true;
            window.clearInterval(timer);
            window.removeEventListener(CHANGED, onChanged);
        };
    }, [open, read]);

    const change = useCallback(
        ({ route, ...body }: PermissionChange) => {
            changes.current += 1;
            fetchList(`/api/permissions/${route}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            }).then(
                list => {
                    changes.current += 1;
                    setData(list);
                    setChangeError(null);
                    /* the plugins' own list carries the game's `blocked`: tell its readers */
                    guard(
                        window.dispatchEvent(new Event(CHANGED)),
                        'the change event was cancelled',
                    );
                },
                (e: unknown) => {
                    changes.current += 1;
                    /* the PC's reason is written on the page; the list is read again so what
                     * shows is what the PC holds */
                    setChangeError(errorText(e));
                    read().then(
                        () => setReadError(null),
                        (f: unknown) => setReadError(errorText(f)),
                    );
                },
            );
        },
        [fetchList, read],
    );

    return { data, error: changeError ?? readError, stale: readError !== null, change };
}
