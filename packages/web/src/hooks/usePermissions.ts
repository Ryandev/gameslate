import { useCallback, useEffect, useRef, useState } from 'react';
import { guard } from '@gameslate/sdk';
import {
    PermissionsListingSchema,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { CHANGED } from './usePlugins.js';
import { pollAfterAnswer } from './pollAfterAnswer.js';
import { singleFlight } from './singleFlight.js';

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

/** What names the control a change came from, for `isSaving` (SETTINGS-645). */
export const savingKey = (c: PermissionChange): string =>
    c.route === 'folder' ? `folder:${c.gameId}:${c.folder}` : `${c.route}:${c.gameId}`;

export interface PermissionsApi {
    /** whether the change of the control `savingKey` names is being saved: it says "Saving…" and
     * waits for the PC (SETTINGS-645) */
    isSaving: (key: string) => boolean;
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

async function fetchList(url: string, init?: RequestInit): Promise<PermissionsListing> {
    const resp = await fetch(url, { cache: 'no-store', ...init });
    const reason = resp.ok ? '' : await readReason(resp);
    guard(resp.ok, () => reason);
    return PermissionsListingSchema.parse(await resp.json());
}

/* the one read of the list this page has going, shared by every reader (SETTINGS-640) */
const lists = singleFlight(() => fetchList('/api/permissions'));

/* a change's body is small, so it may outlive the page (SETTINGS-646) */
const KEEPALIVE = { keepalive: true } as const;

/** `open`: the page is shown and this screen may ask. The list is paired-only, so nothing is asked
 * of the PC before. */
export function usePermissions(open: boolean): PermissionsApi {
    const [data, setData] = useState<PermissionsListing | null>(null);
    const [saving, setSaving] = useState<ReadonlyMap<string, number>>(new Map());
    const isSaving = useCallback((key: string) => (saving.get(key) ?? 0) > 0, [saving]);
    const saved = useCallback((key: string, by: 1 | -1) => {
        setSaving(m => new Map(m).set(key, Math.max(0, (m.get(key) ?? 0) + by)));
    }, []);
    /* a failed read clears with the next good one; a refusal stays until the next change (a good
     * poll must not wipe the reason the player was just given) */
    const [readError, setReadError] = useState<string | null>(null);
    const [changeError, setChangeError] = useState<string | null>(null);
    /* counts the changes begun and ended: a read that began before one may hold the list from
     * before it, and is dropped */
    const changes = useRef(0);

    /* a poll joins the read going; after a change a read waits for it and reads once more */
    const read = useCallback(async (fresh: boolean) => {
        const began = changes.current;
        const list = await (fresh ? lists.fresh() : lists.join());
        if (began === changes.current) setData(list);
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        let stopped = false;
        const tick = (fresh: boolean) =>
            read(fresh).then(
                () => {
                    if (!stopped) setReadError(null);
                },
                (e: unknown) => {
                    if (!stopped) setReadError(errorText(e));
                },
            );
        /* each poll answers its own failure (readError), and the next is asked after its answer */
        const stop = pollAfterAnswer(() => tick(false), POLL_MS);
        /* as the poll: tick() answers its own failure */
        const onChanged = () => void tick(true);
        window.addEventListener(CHANGED, onChanged);
        return () => {
            stopped = true;
            stop();
            window.removeEventListener(CHANGED, onChanged);
        };
    }, [open, read]);

    const change = useCallback(
        (pressed: PermissionChange) => {
            const { route, ...body } = pressed;
            const key = savingKey(pressed);
            changes.current += 1;
            saved(key, 1);
            /* sent now, and let finish if the page is left (SETTINGS-646) */
            fetchList(`/api/permissions/${route}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                ...KEEPALIVE,
            }).then(
                list => {
                    changes.current += 1;
                    saved(key, -1);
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
                    saved(key, -1);
                    /* the PC's reason is written on the page; the list is read again so what
                     * shows is what the PC holds */
                    setChangeError(errorText(e));
                    read(true).then(
                        () => setReadError(null),
                        (f: unknown) => setReadError(errorText(f)),
                    );
                },
            );
        },
        [read, saved],
    );

    return { isSaving, data, error: changeError ?? readError, stale: readError !== null, change };
}
