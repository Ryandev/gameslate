import { z } from 'zod';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import {
    carriedLlmSettings,
    LEGACY_CARRIED_LLM_KEY,
    llmSettingsFromCarried,
    saveLlmSettings,
} from '../ai/ai-settings.js';
import { guard } from '@gameslate/sdk';

/*
 * A page opened by IP address (a QR code, a typed address) stops working when the router hands
 * the machine a new one. The app offers, once per origin, to move to the machine's .local name.
 * Origins don't share localStorage, so the device's settings travel in the new URL's fragment
 * (never sent to the server) and are stored, then stripped, on arrival. The AI settings travel
 * without the key, which is typed again on the new address (SETTINGS-27).
 */

/** Set once the player has answered the offer, either way: it is never shown again here. */
export const ASKED_KEY = 'gameslate.hostnameAsked';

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

/* A name that doesn't resolve can hang until the browser gives up; this is the player's wait. */
export const PING_TIMEOUT_MS = 4000;

const CARRY_PARAM = 'carry';
/* A tab opened before 2026-12-12 carried the pairing token (dropped: there is none now) and the
 * AI settings under their storage key, with the key; links from such a tab arrive for as long as
 * one stays open. */
const LEGACY_TOKEN_KEY = 'gameslate.pairingToken';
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

/** How long the PC has to give its names before the offer is given up on (a PC slow to answer
 * is no offer, not one that waits behind the page). */
export const NAMES_LIMIT_MS = 5000;

/** The daemon's names for this machine, best first; rejects when they take longer than `limitMs`
 * (the timer is the browser's, which doesn't run backwards: a test stands in for it). */
export async function fetchHostNames(
    fetchFn: typeof fetch,
    limitMs: number = NAMES_LIMIT_MS,
): Promise<string[]> {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            stop.abort();
            reject(new Error(`/api/hostnames gave no answer in ${limitMs} ms`));
        }, limitMs);
    });
    const answer = (async () => {
        const res = await fetchFn('/api/hostnames', { signal: stop.signal });
        guard(res.ok, `/api/hostnames answered ${res.status}`);
        return HostNamesSchema.parse(await res.json()).names;
    })();
    try {
        return await Promise.race([answer, late]);
    } finally {
        clearTimeout(timer);
        /* Recovered: a late answer, or the abort, after the limit passed: nothing waits for it. */
        answer.catch(() => undefined);
    }
}

/** The first name whose daemon answers from this device, or null when none does. */
export async function findReachableName(
    names: readonly string[],
    origin: (name: string) => string,
    fetchFn: typeof fetch,
): Promise<string | null> {
    for (const name of names) {
        try {
            const res = await fetchFn(`${origin(name)}/api/ping`, {
                cache: 'no-store',
                signal: AbortSignal.timeout(PING_TIMEOUT_MS),
            });
            if (res.ok) return name;
        } catch {
            /* Reported: not reachable by this name (no mDNS on this device or network, the network
             * permission refused, or timed out): the answer is "no", so try the next. */
        }
    }
    return null;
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
