import { useCallback, useEffect, useRef, useState } from 'react';
import {
    MakeMainAnswerSchema,
    PairingCodeSchema,
    PairingViewSchema,
    type MakeMainAnswer,
    type PairingCode,
    type PairingView,
    guard,
} from '@gameslate/sdk';
import { hasTouchScreen } from '../connection/pairing-link.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { useLatest } from './useLatest.js';
import { usePlugins, type PluginsApi } from './usePlugins.js';

/*
 * Pairing as Settings sees it (docs/specs/pairing.md): who this page is to the PC, and on the
 * PC's own page, or the primary device's, its devices, pending codes and the code just made. The page
 * that finds GameSlate has no primary device claims it, once, when it opens (PAIRING-59): the app
 * shell mounts this for every page, not only Settings (#259).
 */

/* the PC's own page asks again this often while Settings is open (it asks once on any other page): a device that pairs or a code
 * that runs out shows without a reload */
const PC_POLL_MS = 5000;

/** What a Make primary came to: `before` is who the PC says the primary device was at the move, not
 * whoever this page's list held before the press (PAIRING-111). */
export type MakeMainResult =
    { kind: 'refused'; said: string } | { kind: 'made'; before: MakeMainAnswer['before'] };

export interface PairingApi {
    /** undefined until the PC answers */
    view: PairingView | undefined;
    /** why the last read or change failed, in the PC's words when it said them */
    error: string | null;
    /** the code Add a device made, until it's closed */
    code: PairingCode | null;
    add: () => void;
    /** a fresh code in place of the one on screen, whose digits wrong tries used up (PAIRING-142): the
     * old one is cancelled once the new one is here */
    renew: () => void;
    closeCode: () => void;
    cancel: (id: string) => void;
    remove: (id: string) => void;
    /** the PC's own page makes a paired device the primary device (PAIRING-79): what the PC did, or
     * why not in its words */
    makeMain: (id: string) => Promise<MakeMainResult>;
    /** gives a device a name, or with an empty one takes it away: `id` from a page that manages
     * devices, null for this device itself (PAIRING-137). Resolves null once the PC has kept it,
     * else why not in its words */
    rename: (id: string | null, name: string) => Promise<string | null>;
    /** resolves null once the PC has reset, else why it didn't (also in `error`) */
    reset: () => Promise<string | null>;
    /** reads who this page is again, and claims if GameSlate has since lost its primary device (a
     * reset under an open page) */
    recheck: () => void;
}

/** What a page that manages devices is shown: the devices and the codes waiting. */
export type ManagingView = Extract<PairingView, { asker: 'pc' | 'primary' }>;

/** Whether this page manages devices (PAIRING-60): the PC's own page or the primary device. */
export const managesDevices = (view: PairingView | undefined): view is ManagingView =>
    view?.asker === 'pc' || view?.asker === 'primary';

/* GameSlate has no primary device, so this page's opening claims it (PAIRING-59) */
const mayClaim = (view: PairingView, gateSawNoMain: boolean): boolean => {
    switch (view.asker) {
        case 'pc':
            return view.main === 'none';
        case 'primary':
            return false;
        case 'paired':
        case 'unpaired':
            /* a gate whose own opening read didn't see "no primary device" (it failed, or a page left
             * open since before a reset) lets no other device claim (PAIRING-72) */
            return !view.hasMain && gateSawNoMain;
    }
};

/** What the door gives the app (PAIRING-72): where to go when the PC says the device is unpaired,
 * and whether the door's own opening read saw GameSlate with no primary device. */
export interface PairingDoor {
    onUnpaired: (hasMain: boolean) => void;
    mayClaim: boolean;
}

/** Whether this page may change what the PC runs or reads (PAIRING-16): the PC itself or a
 * paired device. Undefined while unknown: never shown as "not paired". */
export function mayChangeOf(view: PairingView | undefined): boolean | undefined {
    return view === undefined ? undefined : view.asker !== 'unpaired';
}

/** What a reset says when the PC's answer never arrived (the connection dropped): not that it
 * didn't reset, for it may have (SETTINGS-587). */
export const RESET_NO_ANSWER =
    "The PC didn't answer, so it may have reset. Reload this page to see.";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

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

/* the PC's own page moves the primary device (PAIRING-79): what it did, else why not in its words;
 * the box that asked says it, so the page's pairing error is left alone */
const makeMainWith =
    (show: (json: unknown) => unknown) =>
    (id: string): Promise<MakeMainResult> =>
        ask('/api/pairing/main', { id })
            .then(json => {
                const answer = MakeMainAnswerSchema.parse(json);
                /* show sets the view; the view it returns is not needed here */
                void show(answer.view);
                return { kind: 'made', before: answer.before } satisfies MakeMainResult;
            })
            .catch((e: unknown): MakeMainResult => ({ kind: 'refused', said: messageOf(e) }));

/* a name for a device: a refusal is said in the row that asked, so the page's pairing error is left
 * alone. A read already on its way holds the old name, and is ignored once this settles */
const renameWith =
    (o: ReadOrder, show: (json: unknown) => unknown): PairingApi['rename'] =>
    (id, name) =>
        ask('/api/pairing/rename', id === null ? { name } : { id, name })
            .then(json => {
                o.settledAt = ++o.seq;
                /* show sets the view; the view it returns is not needed here */
                void show(json);
                return null;
            })
            .catch(messageOf);

/** The order of a page's reads and its claim: see `usePairing`. */
interface ReadOrder {
    seq: number;
    claiming: boolean;
    settledAt: number;
}

/** Posts the claim; the loser reads who the primary device is and says so in the PC's words. While it
 * is on its way (`claiming`) and after it settles (`settledAt`), earlier reads are ignored. */
function claimMain(
    o: ReadOrder,
    on: {
        show: (json: unknown) => PairingView;
        fail: (e: unknown) => void;
        leave: (hasMain: boolean) => void;
    },
): Promise<unknown> {
    o.claiming = true;
    return ask('/api/pairing/claim', { touch: hasTouchScreen() })
        .then(on.show)
        .catch((e: unknown) =>
            ask('/api/pairing')
                .then(on.show)
                .then(next => {
                    on.fail(e);
                    if (next.asker === 'unpaired') on.leave(next.hasMain);
                })
                .catch(on.fail),
        )
        .finally(() => {
            o.claiming = false;
            o.settledAt = ++o.seq;
        });
}

/** Asks the PC on opening, and again each time the page's live connection comes back (Remove
 * closes a device's connection to tell it) and each time a link pairs this page (`paired`
 * counts them): PAIRING-40. */
export function usePairing(
    connStatus: ConnStatus,
    paired: number,
    polls = true,
    door?: PairingDoor,
): PairingApi {
    const leave = useLatest(door?.onUnpaired);
    /* no door (a test of the hook alone): the first answer decides, as for any page */
    const gateSawNoMain = useLatest(door?.mayClaim ?? true);
    /* A read that begins while the claim is on its way, or before it was answered, says what the PC
     * held before the claim: it is ignored (a socket going live and closing must not send the
     * first device out of its own claim). */
    const order = useRef<ReadOrder>({ seq: 0, claiming: false, settledAt: 0 });
    const [view, setView] = useState<PairingView | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [code, setCode] = useState<PairingCode | null>(null);
    const fail = useCallback((e: unknown) => setError(messageOf(e)), []);
    const show = useCallback((json: unknown) => {
        const next = PairingViewSchema.parse(json);
        setView(next);
        setError(null);
        /* the code on screen goes once it's spent, cancelled or expired (it leaves `pending`) */
        if (next.asker === 'pc' || next.asker === 'primary')
            setCode(c => (c !== null && next.pending.some(p => p.id === c.id) ? c : null));
        return next;
    }, []);
    /* once per opening (the first answer decides): a claim that loses reads who the primary device is */
    const claimed = useRef(false);
    const claim = useCallback(
        () => claimMain(order.current, { show, fail, leave: hasMain => leave.current?.(hasMain) }),
        [show, fail, leave],
    );
    /* a read that fails leaves who this page is unknown: no change is offered on an old answer */
    const read = useCallback(() => {
        const o = order.current;
        const mine = ++o.seq;
        const ignored = () => o.claiming || mine < o.settledAt;
        return ask('/api/pairing')
            .then(json => {
                if (ignored()) return undefined;
                /* this load's first answer decides, whatever it says: a page opened while a
                 * primary device existed never claims, e.g. after a reset (PAIRING-59, 62) */
                const deciding = !claimed.current;
                claimed.current = true;
                /* a page about to claim is not shown "unpaired" meanwhile: until the claim
                 * answers it is not yet told who it is (FIRSTRUN-102) */
                if (deciding && mayClaim(PairingViewSchema.parse(json), gateSawNoMain.current))
                    return claim();
                const next = show(json);
                /* never a claim of its own: an unpaired page is shown the unpaired page, which
                 * says GameSlate was reset and waits for a reload (PAIRING-72) */
                if (next.asker === 'unpaired') leave.current?.(next.hasMain);
                return undefined;
            })
            .catch((e: unknown) => {
                setView(undefined);
                fail(e);
            });
    }, [show, fail, claim, leave, gateSawNoMain]);
    usePairingReads(read, { connStatus, paired, polling: managesDevices(view) && polls });
    const newCode = () =>
        ask('/api/pairing/add', {}).then(json => {
            setCode(PairingCodeSchema.parse(json));
            setError(null);
        });
    const change = (route: string, body: object) =>
        void ask(`/api/pairing/${route}`, body).then(show).catch(fail);
    return {
        view,
        error,
        code,
        add: () => {
            /* a refusal is shown in the page's pairing error: nothing is left to await */
            void newCode().then(read).catch(fail);
        },
        renew: () => {
            const old = code;
            /* as for add */
            void newCode()
                .then(() => (old === null ? read() : change('cancel', { id: old.id })))
                .catch(fail);
        },
        closeCode: () => setCode(null),
        cancel: id => change('cancel', { id }),
        remove: id => change('remove', { id }),
        makeMain: makeMainWith(show),
        rename: renameWith(order.current, show),
        reset: () => resetPc(show, fail),
        recheck: () => {
            /* only the PC's own page gets the right to claim back (PAIRING-59, 62) */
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
