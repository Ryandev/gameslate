import { useCallback, useEffect, useRef, useState } from 'react';
import {
    PairingCodeSchema,
    PairingViewSchema,
    type PairingCode,
    type PairingView,
    guard,
} from '@gameslate/sdk';
import type { ConnStatus } from '../session/liveMessages.js';
import { useLatest } from './useLatest.js';
import { usePlugins, type PluginsApi } from './usePlugins.js';

/*
 * Pairing as Settings sees it (docs/specs/pairing.md): who this page is to the PC, and on the
 * PC's own page, or the main device's, its devices, pending codes and the code just made. The page
 * that finds GameSlate has no main device claims it, once, when it opens (PAIRING-59): the app
 * shell mounts this for every page, not only Settings (#259).
 */

/* the PC's own page asks again this often while Settings is open (it asks once on any other page): a device that pairs or a code
 * that runs out shows without a reload */
const PC_POLL_MS = 5000;

export interface PairingApi {
    /** undefined until the PC answers */
    view: PairingView | undefined;
    /** why the last read or change failed, in the PC's words when it said them */
    error: string | null;
    /** the code Add a device made, until it's closed */
    code: PairingCode | null;
    add: () => void;
    closeCode: () => void;
    cancel: (id: string) => void;
    remove: (id: string) => void;
    /** resolves null once the PC has reset, else why it didn't (also in `error`) */
    reset: () => Promise<string | null>;
    /** reads who this page is again, and claims if GameSlate has since lost its main device (a
     * reset under an open page) */
    recheck: () => void;
}

/** Whether this page manages devices (PAIRING-60): the PC's own page or the main device. */
export const managesDevices = (
    view: PairingView | undefined,
): view is Extract<PairingView, { asker: 'pc' | 'primary' }> =>
    view?.asker === 'pc' || view?.asker === 'primary';

/* GameSlate has no main device, so this page's opening claims it (PAIRING-59) */
const mayClaim = (view: PairingView): boolean => {
    switch (view.asker) {
        case 'pc':
            return view.main === 'none';
        case 'primary':
            return false;
        case 'paired':
        case 'unpaired':
            return !view.hasMain;
    }
};

/** Whether this page may change what the PC runs or reads (PAIRING-16): the PC itself or a
 * paired device. Undefined while unknown: never shown as "not paired". */
export function mayChangeOf(view: PairingView | undefined): boolean | undefined {
    return view === undefined ? undefined : view.asker !== 'unpaired';
}

/** What a reset says when the PC's answer never arrived (the connection dropped): not that it
 * didn't reset, for it may have (SETTINGS-587). */
export const RESET_NO_ANSWER =
    "The PC didn't answer, so it may have reset. Reload this page to see.";

const reasonOf = async (res: Response): Promise<string> => {
    const body: unknown = await res.json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string')
        return body.error;
    return `HTTP ${res.status}`;
};

/** The fetch itself rejected: no answer came back at all (the connection dropped). */
class NoAnswerError extends Error {}

async function ask(url: string, body?: object, noAnswerIsLost = false): Promise<unknown> {
    const res = await fetch(
        url,
        body === undefined
            ? { cache: 'no-store' }
            : {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(body),
              },
    ).catch((e: unknown) => {
        /* fetch rejects with a TypeError when nothing answered */
        throw noAnswerIsLost && e instanceof TypeError ? new NoAnswerError() : e;
    });
    const failure = res.ok ? '' : await reasonOf(res);
    guard(res.ok, () => failure);
    const json: unknown = await res.json();
    return json;
}

/** Resets the PC; resolves null once it has, else why it didn't (also given to `fail`). */
async function resetPc(show: (json: unknown) => unknown, fail: (e: unknown) => void) {
    let json: unknown;
    try {
        json = await ask('/api/pairing/reset', {}, true);
    } catch (e) {
        /* Reported: only the fetch itself failing is a lost answer (SETTINGS-587); every other
         * failure is said in its own words, in `error` and in what reset returns */
        const lost = e instanceof NoAnswerError;
        fail(lost ? new Error(RESET_NO_ANSWER) : e);
        if (lost) return RESET_NO_ANSWER;
        return e instanceof Error ? e.message : String(e);
    }
    /* what the page makes of an answer it got is its own code: a failure there surfaces */
    /* show sets the view; the view it returns is not needed here */
    void show(json);
    return null;
}

/* when the page asks the PC who it is: on opening, each time the live connection comes back, each
 * time a link pairs this page, and while it manages devices, on a timer */
function usePairingReads(
    read: () => Promise<unknown>,
    when: { connStatus: ConnStatus; paired: number; polling: boolean },
): void {
    const { paired, polling } = when;
    const live = when.connStatus === 'live';
    const wasLive = useRef<boolean | null>(null);
    useEffect(() => {
        const opening = wasLive.current === null;
        const cameBack = live && wasLive.current === false;
        wasLive.current = live;
        if (opening || cameBack) void read();
    }, [read, live]);
    /* the socket closed or couldn't open: a removed device finds out it is unpaired (PAIRING-72, 74) */
    const offline = when.connStatus === 'offline';
    useEffect(() => {
        /* `read` shows its own failure in the page's pairing error: nothing is left to await */
        if (offline && wasLive.current !== null) void read();
    }, [read, offline]);
    useEffect(() => {
        if (paired > 0) void read();
    }, [read, paired]);
    useEffect(() => {
        if (!polling) return undefined;
        const timer = window.setInterval(() => void read(), PC_POLL_MS);
        return () => window.clearInterval(timer);
    }, [read, polling]);
}

/** Asks the PC on opening, and again each time the page's live connection comes back (Remove
 * closes a device's connection to tell it) and each time a link pairs this page (`paired`
 * counts them): PAIRING-40. */
export function usePairing(
    connStatus: ConnStatus,
    paired: number,
    polls = true,
    onUnpaired?: (hasMain: boolean) => void,
): PairingApi {
    const leave = useLatest(onUnpaired);
    const [view, setView] = useState<PairingView | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [code, setCode] = useState<PairingCode | null>(null);
    const fail = useCallback((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
    }, []);
    const show = useCallback((json: unknown) => {
        const next = PairingViewSchema.parse(json);
        setView(next);
        setError(null);
        /* the code on screen goes once it's spent, cancelled or expired (it leaves `pending`) */
        if (next.asker === 'pc' || next.asker === 'primary')
            setCode(c => (c !== null && next.pending.some(p => p.id === c.id) ? c : null));
        return next;
    }, []);
    /* once per opening (the first answer decides), so a claim that loses is not asked again; the loser reads who the main
     * device is and says so in the PC's words */
    const claimed = useRef(false);
    const claim = useCallback(
        () =>
            ask('/api/pairing/claim', {})
                .then(show)
                .catch((e: unknown) =>
                    ask('/api/pairing')
                        .then(show)
                        .then(next => {
                            fail(e);
                            if (next.asker === 'unpaired') leave.current?.(next.hasMain);
                        })
                        .catch(fail),
                ),
        [show, fail, leave],
    );
    /* a read that fails leaves who this page is unknown: no change is offered on an old answer */
    const read = useCallback(
        () =>
            ask('/api/pairing')
                .then(show)
                .then(next => {
                    /* this load's first answer decides, whatever it says: a page opened while a
                     * main device existed never claims, e.g. after a reset (PAIRING-59, 62) */
                    const deciding = !claimed.current;
                    claimed.current = true;
                    if (deciding && mayClaim(next)) return claim();
                    /* never a claim of its own: an unpaired page is shown the unpaired page, which
                     * says GameSlate was reset and waits for a reload (PAIRING-72) */
                    if (next.asker === 'unpaired') leave.current?.(next.hasMain);
                    return undefined;
                })
                .catch((e: unknown) => {
                    setView(undefined);
                    fail(e);
                }),
        [show, fail, claim, leave],
    );
    usePairingReads(read, { connStatus, paired, polling: managesDevices(view) && polls });
    const change = (route: string, body: object) =>
        void ask(`/api/pairing/${route}`, body).then(show).catch(fail);
    return {
        view,
        error,
        code,
        add: () =>
            void ask('/api/pairing/add', {})
                .then(json => {
                    setCode(PairingCodeSchema.parse(json));
                    setError(null);
                    return read();
                })
                .catch(fail),
        closeCode: () => setCode(null),
        cancel: id => change('cancel', { id }),
        remove: id => change('remove', { id }),
        reset: () => resetPc(show, fail),
        recheck: () => {
            /* only the PC's own page may get the right to claim back; any other page keeps what its
             * first answer decided (PAIRING-59, 62) */
            if (view?.asker === 'pc') claimed.current = false;
            /* `read` shows its own failure in the page's pairing error: nothing is left to await */
            void read();
        },
    };
}

/** Settings' plugins, which re-read every manifest when the cog opens only for the PC or a
 * paired device (PAIRING-16). */
export function useSettingsPlugins(pairing: PairingApi): PluginsApi {
    return usePlugins(true, mayChangeOf(pairing.view) === true);
}
