import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { isStrictPage } from '../hooks/useReloadOnStrictPage.js';
import { framedByServedPage, GuideSchema, GuidesReplySchema, type Guide } from './guides.js';

export interface GuidesApi {
    /** this game's guides, in the order saved; empty until the PC answers */
    guides: Guide[];
    /** why the list could not be read, in the PC's words */
    listError: string | null;
    /** why the last save failed, in the PC's words; cleared when the add box opens */
    addError: string | null;
    /** why the last removal failed, in the PC's words, and the guide it was for: shown only on
     * that guide's page, so a failure never follows the player to another guide */
    removeError: RemoveError | null;
    clearErrors: () => void;
    /** saves a guide; resolves to the saved guide and whether its site needs the page loaded
     * again (GUIDES-20), or null with `addError` set, unless the box that asked is gone by then */
    add: (url: string, name: string, stillUp?: () => boolean) => Promise<AddedGuide | null>;
    /** removes a guide; true once the PC has removed it */
    remove: (id: string) => Promise<boolean>;
    /** whether this guide's site is not yet allowed by the policy the page was served with, so its
     * frame would stay blank until the page is loaded again (GUIDES-16) */
    needsReload: (guide: Guide) => boolean;
}

export interface AddedGuide {
    guide: Guide;
    needsReload: boolean;
}

export interface RemoveError {
    guideId: string;
    message: string;
}

const AddedSchema = z.object({
    guide: GuideSchema,
    guides: GuidesReplySchema.shape.guides,
    frameOrigins: GuidesReplySchema.shape.frameOrigins,
});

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

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The guides saved for `gameId` (null: no game, so none), read from the PC (GUIDES-10), and
 * again whenever `readAgain` changes: the PC says another screen saved or removed one (GUIDES-18). */
export function useGuides(gameId: string | null, readAgain = 0): GuidesApi {
    const [all, setAll] = useState<Record<string, Guide[]>>({});
    const [listError, setListError] = useState<string | null>(null);
    const [addError, setAddError] = useState<string | null>(null);
    const [removeError, setRemoveError] = useState<RemoveError | null>(null);
    /* what the page may frame, as the first read said: the policy this page was served with */
    const served = useRef<string[] | null>(null);

    useEffect(() => {
        let live = true;
        ask('/api/guides')
            .then(json => {
                if (!live) return;
                const reply = GuidesReplySchema.parse(json);
                served.current ??= reply.frameOrigins;
                setAll(reply.guides);
                setListError(null);
            })
            .catch((e: unknown) => {
                if (live) setListError(messageOf(e));
            });
        return () => {
            live = false;
        };
    }, [readAgain]);

    const clearErrors = useCallback(() => {
        setAddError(null);
        setRemoveError(null);
    }, []);

    const needsReload = (guide: Guide): boolean =>
        isStrictPage() || (served.current !== null && !framedByServedPage(guide, served.current));

    return {
        guides: gameId === null ? [] : (all[gameId] ?? []),
        listError,
        addError,
        removeError,
        clearErrors,
        needsReload,
        add: async (url, name, stillUp = () => true) => {
            if (gameId === null) {
                setAddError('Open a game first: a guide belongs to a game.');
                return null;
            }
            try {
                const done = AddedSchema.parse(
                    await ask('/api/guides', { gameId, url, ...(name.trim() ? { name } : {}) }),
                );
                setAll(done.guides);
                setAddError(null);
                /* the first read was lost: this answer's list has the new site, so the page can't
                 * have been served a policy known to allow it */
                served.current ??= [];
                return { guide: done.guide, needsReload: needsReload(done.guide) };
            } catch (e) {
                /* Recovered: a failed add is shown beside its own form (addError), never in one opened
                 * since; the list is not updated. */
                if (stillUp()) setAddError(messageOf(e));
                return null;
            }
        },
        remove: async id => {
            if (gameId === null) return false;
            try {
                setAll(
                    GuidesReplySchema.parse(await ask('/api/guides/remove', { gameId, id })).guides,
                );
                /* another guide's failure stays its own */
                setRemoveError(prev => (prev?.guideId === id ? null : prev));
                return true;
            } catch (e) {
                /* Recovered: a failed removal is shown against that guide (removeError); the list is not updated. */
                setRemoveError({ guideId: id, message: messageOf(e) });
                return false;
            }
        },
    };
}
