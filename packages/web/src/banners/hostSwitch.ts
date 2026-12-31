import { z } from 'zod';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import {
    carriedLlmSettings,
    LEGACY_CARRIED_LLM_KEY,
    llmSettingsFromCarried,
    saveLlmSettings,
} from '../ai/ai-settings.js';
import { guard } from '@mabelguide/sdk';

/*
 * A page opened by IP address (a QR code, a typed address) stops working when the router hands
 * the machine a new one. The unpaired page recommends the machine's .local name when this device can
 * open it (PAIRING-100), and moves there with nothing in the address.
 * Settings carried from an http address (the landing page's) arrive in the URL's fragment (never
 * sent to the server) and are stored, then stripped, here. The AI settings travel
 * without the key, which is typed again on the new address (SETTINGS-27).
 */

/** Set once the player has chosen to stay at this address: it is never recommended again here. */
export const ASKED_KEY = 'mabel.hostnameAsked';

/* Settings that move with the player. Not the caches (last state) or the pins: the daemon keeps
 * those and sends them on connect. The landing page (the daemon's `tls/landing-page.ts`) carries
 * the same ones from http to https: `tests/landing-carry.test.ts` fails when the lists differ. */
export const CARRIED_KEYS = [
    STORAGE_KEYS.activePanel,
    STORAGE_KEYS.mapOptions,
    STORAGE_KEYS.inventoryOptions,
    STORAGE_KEYS.missionsOptions,
    STORAGE_KEYS.chatOptions,
] as const;
/* the AI settings, without the key: the AI settings' module writes and reads them */
const AI_PARAM = 'ai';

const CARRY_PARAM = 'carry';
/* A tab opened before 2026-12-12 carried the pairing token (dropped: there is none now) and the
 * AI settings under their storage key, with the key; links from such a tab arrive for as long as
 * one stays open. */
const LEGACY_TOKEN_KEY = 'mabel.pairingToken';
const CarriedSchema = z.record(
    z.enum([...CARRIED_KEYS, AI_PARAM, LEGACY_CARRIED_LLM_KEY, LEGACY_TOKEN_KEY]),
    z.string(),
);
const HostNamesSchema = z.object({ names: z.array(z.string().min(1)).min(1) });

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** A non-loopback IPv4 or IPv6 address: the hosts the offer is for. */
export function isLanIpHost(hostname: string): boolean {
    const v4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
    const v6 = hostname.includes(':');
    const loopback = hostname.startsWith('127.') || hostname === '[::1]';
    return (v4 || v6) && !loopback;
}

export function shouldOfferHostname(hostname: string, storage: Pick<Storage, 'getItem'>): boolean {
    return isLanIpHost(hostname) && storage.getItem(ASKED_KEY) === null;
}

/** How long the whole look may take, the PC's names and the tries together: the unpaired page waits
 * for it, so that nothing moves once it is drawn (PAIRING-100). Over the first resend of a lost
 * `.local` question (1 s, RFC 6762); a name this device can't open mostly fails at once. */
export const LOOK_LIMIT_MS = 3000;

/** The PC's own names. */
export async function fetchHostNames(fetchFn: typeof fetch, stop: AbortSignal): Promise<string[]> {
    const res = await fetchFn('/api/hostnames', { signal: stop });
    guard(res.ok, `/api/hostnames answered ${res.status}`);
    return HostNamesSchema.parse(await res.json()).names;
}

/** The name Mabel answers at from this device, or null when none does. All are tried at once: the
 * PC serves its page at one of them only (PAIRING-05), so the first to answer is that one, and no
 * try waits for another to give up. Nothing of this device's goes along (PAIRING-101). */
export async function findReachableName(
    names: readonly string[],
    origin: (name: string) => string,
    fetchFn: typeof fetch,
    stop: AbortSignal,
): Promise<string | null> {
    const tryName = async (name: string) => {
        const res = await fetchFn(`${origin(name)}/api/ping`, {
            cache: 'no-store',
            credentials: 'omit',
            signal: stop,
        });
        guard(res.ok, `${name} answered ${res.status}`);
        return name;
    };
    try {
        return await Promise.any(names.map(tryName));
    } catch {
        /* Reported: no name can be opened from here (not found on this network, its certificate not
         * trusted, or stopped): the answer is "no". */
        return null;
    }
}

/** The name to recommend opening Mabel at, or null: none reachable, or no answer in `limitMs` (the
 * timer is the browser's, which doesn't run backwards). `stop` ends the look early. */
export async function lookForName(
    origin: (name: string) => string,
    fetchFn: typeof fetch,
    stop: AbortController,
    limitMs: number = LOOK_LIMIT_MS,
): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(resolve => {
        timer = setTimeout(() => {
            stop.abort();
            resolve(null);
        }, limitMs);
    });
    const look = fetchHostNames(fetchFn, stop.signal).then(
        names => findReachableName(names, origin, fetchFn, stop.signal),
        /* Recovered: a PC that can't say its names: nothing to recommend, and the page goes on here. */
        () => null,
    );
    try {
        return await Promise.race([look, late]);
    } finally {
        clearTimeout(timer);
        /* a name still being tried is let go */
        stop.abort();
    }
}

/** Takes a `#carry=…` off the address bar without storing it (PAIRING-72): the unpaired page
 * doesn't import settings, and a carry (an AI key among them) mustn't sit in the address until
 * pairing. */
export function dropCarry(
    loc: Pick<Location, 'hash' | 'pathname' | 'search'>,
    hist: Pick<History, 'replaceState'>,
): void {
    if (new URLSearchParams(loc.hash.replace(/^#/, '')).has(CARRY_PARAM))
        hist.replaceState(null, '', loc.pathname + loc.search);
}

/** `#carry=…` holding the settings this device has saved. */
export function carryHash(storage: Pick<Storage, 'getItem'>): string {
    const saved: Record<string, string> = {};
    for (const key of CARRIED_KEYS) {
        const value = storage.getItem(key);
        if (value !== null) saved[key] = value;
    }
    const ai = carriedLlmSettings(storage);
    if (ai !== null) saved[AI_PARAM] = ai;
    return `#${new URLSearchParams({ [CARRY_PARAM]: JSON.stringify(saved) }).toString()}`;
}

/** What a `#carry=…` did on arrival: brought nothing, was stored, was dropped because this
 * address has settings of its own, or couldn't be read. */
export type CarryResult = 'none' | 'stored' | 'kept' | 'unreadable';

/* Any setting a carry brings, already on this address: the player has used the app here. */
function holdsCarriedSettings(storage: Pick<Storage, 'getItem'>): boolean {
    return (
        CARRIED_KEYS.some(key => storage.getItem(key) !== null) ||
        carriedLlmSettings(storage) !== null
    );
}

/** Stores the settings a `#carry=…` brought, only into an address holding none yet: any site
 * can open a carry link, and one into an app in use would change how it shows (the hint tier
 * among them) with no word from the player (PAIRING-45). Throws, having stored nothing, on a
 * carry it can't read. */
export function importCarried(
    hash: string,
    storage: Store,
    pageHost: string,
): Exclude<CarryResult, 'unreadable'> {
    const raw = new URLSearchParams(hash.replace(/^#/, '')).get(CARRY_PARAM);
    if (raw === null) return 'none';
    const carried = CarriedSchema.parse(JSON.parse(raw));
    if (holdsCarriedSettings(storage)) return 'kept';
    const {
        [AI_PARAM]: ai,
        [LEGACY_CARRIED_LLM_KEY]: legacyAi,
        [LEGACY_TOKEN_KEY]: _token,
        ...rest
    } = carried;
    const aiRaw = ai ?? legacyAi;
    const llm = aiRaw === undefined ? null : llmSettingsFromCarried(aiRaw, pageHost);
    for (const [key, value] of Object.entries(rest)) storage.setItem(key, value);
    if (llm) saveLlmSettings(llm, storage);
    return 'stored';
}

/**
 * At startup: stores settings a `#carry=…` brought and takes them out of the address bar at once,
 * read or not, so a reload can't trip on it again. They hold the AI settings (SETTINGS-17), so
 * the address is replaced, not pushed: the history keeps no entry with the fragment, on either
 * side (`openReplacing` sends it).
 */
export function applyCarriedSettings(
    loc: Pick<Location, 'hash' | 'pathname' | 'search' | 'hostname'> = window.location,
    hist: Pick<History, 'replaceState'> = history,
    storage: Store = localStorage,
): CarryResult {
    let result: CarryResult;
    try {
        result = importCarried(loc.hash, storage, loc.hostname);
    } catch {
        /* Recovered: a link from another version or hand-edited: the page starts with its own settings,
         * and the caller says so */
        result = 'unreadable';
    }
    if (result !== 'none') hist.replaceState(null, '', loc.pathname + loc.search);
    return result;
}

/** What the page says when a `#carry=…` couldn't be read. */
export const CARRY_UNREADABLE =
    "The settings from the old address couldn't be read, so this page starts with its own.";

/** What the page says when a `#carry=…` arrives at an address with settings of its own. */
export const CARRY_KEPT = 'This address already has its own settings, so it keeps them.';

/** Moves to a `#carry=…` address in place of this one, so the page left keeps no history entry
 * pointing at the fragment's settings. */
export function openReplacing(url: string, loc: Pick<Location, 'replace'> = window.location): void {
    loc.replace(url);
}
