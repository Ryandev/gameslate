import type { MapLandmark } from '@gameslate/sdk';
import { z } from 'zod';
import { ChatTurnSchema, ReplyActionSchema, type ReplyAction } from './llm.js';

// Strictly separate, standalone optional panels — NEVER joined into a split screen.
// "reference" (Quick Reference: songs, cycle & form notes) only exists for games that ship one.
export type PanelId = 'map' | 'inventory' | 'missions' | 'reference' | 'chat';

export interface InventoryOptions {
    showCounters: boolean;
    showEquipment: boolean;
    showFieldManual?: boolean;
    equippedFirst: boolean;
    /** an item not found yet is an empty slot: no picture, no name (ITEMS-12) */
    hideNotFound: boolean;
}

export interface MissionsOptions {
    hideCompletedSideQuests: boolean;
    showPersonalNotes: boolean;
    /** finished chapters (or main quests) leave the list; the current one keeps its steps (MISSIONS-15) */
    hideFinishedChapters: boolean;
    /** chapters still ahead are counted, not named (MISSIONS-16) */
    hideAhead: boolean;
}

export interface ChatOptions {
    hintTier: 1 | 2 | 3;
    drawMapTrails: boolean;
    fastMode?: boolean;
}

/** A chat turn as the chat panel shows and saves it. */
export const DisplayTurnSchema = ChatTurnSchema.extend({
    metaNote: z.string().optional(),
    trailLabel: z.string().optional(),
    actions: z.array(ReplyActionSchema).optional(),
});
export type DisplayTurn = z.infer<typeof DisplayTurnSchema>;

export interface AskOptions {
    /** Hint tier for this question only (else the chat's setting). */
    tier?: 1 | 2 | 3;
    /** The map pin the question is about. */
    landmark?: MapLandmark;
    /** The conversation to continue instead of the chat log (e.g. seeded from a Map Nudge). */
    baseTurns?: DisplayTurn[];
    /** The target is in another area: only this map's exits may become waypoints. */
    offMapTarget?: boolean;
}

/** Sends a question to the AI companion (chat panel, or a concise answer where chat is off). */
export type AskCompanion = (promptText: string, opts?: AskOptions) => Promise<void>;

export type WaypointAction = Extract<ReplyAction, { kind: 'waypoint' }>;

/** Where the daemon serves each game's registry data, from the plugin that carries it. */
export const REGISTRY_URL = '/registry';

/** The README's install steps, which end with launching a game through GameSlate. */
export const SETUP_URL = 'https://github.com/Ryandev/gameslate#install';

export const PANEL_ORDER: PanelId[] = ['map', 'inventory', 'missions', 'reference', 'chat'];

export const STORAGE_KEYS = {
    pairingToken: 'gameslate.pairingToken',
    activePanel: 'gameslate.activePanel',
    settingsOpen: 'gameslate.settingsOpen',
    mapOptions: 'gameslate.mapOptions',
    inventoryOptions: 'gameslate.inventoryOptions',
    missionsOptions: 'gameslate.missionsOptions',
    chatOptions: 'gameslate.chatOptions',
    llmSettings: 'gameslate.llmSettings',
    lastGameId: 'gameslate.lastGameId',
    lastState: 'gameslate.lastState',
    completedPins: 'gameslate.completedPins',
    customPins: 'gameslate.customPins',
};

export function chatKeyForGame(gid: string | null): string {
    return `gameslate.chat.${gid ?? '_none'}`;
}

export function eventsKeyForGame(gid: string | null): string {
    return `gameslate.events.${gid ?? '_none'}`;
}

export function humanizeId(raw: string): string {
    return raw.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/** The JSON saved under key, or undefined when nothing (or nothing readable) is saved. */
export function readSaved(key: string): unknown {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : undefined;
    } catch {
        /* Storage blocked (private mode) or a value that isn't JSON: treat as never saved. */
        return undefined;
    }
}

/**
 * A saved value checked against its schema. Anything else (never saved, from an older version of
 * the app, corrupted) gives the fallback: these are this device's own caches and preferences, and
 * the fallback is the same value a new device starts with.
 */
export function loadJson<T>(
    key: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    fallback: T,
): T {
    const r = schema.safeParse(readSaved(key));
    return r.success ? r.data : fallback;
}

export interface UrlConfig {
    token?: string;
    /** the hash carried an older screen setup (`#panels=…`, `#role=…`), which no longer applies */
    staleSetup?: boolean;
}

/** Reads `#token=…` from a location hash. */
export function parseUrlHash(rawHash: string): UrlConfig {
    const hash = rawHash.replace(/^#/, '');
    if (!hash) return {};
    const params = new URLSearchParams(hash);
    const rawToken = params.get('token')?.trim();
    const out: UrlConfig = {};
    if (rawToken && /^[a-fA-F0-9]+$/.test(rawToken)) out.token = rawToken;
    if (params.has('panels') || params.has('role')) out.staleSetup = true;
    return out;
}

/**
 * Applies the page's URL hash once at startup: persists a token, and strips it from the address
 * bar so it isn't shared by accident.
 */
export function parseInitialUrlConfig(): { token?: string } {
    try {
        localStorage.removeItem('gameslate.chat');
        localStorage.removeItem('gameslate.events');
        /* every screen shows every page now: a saved choice of pages is dropped */
        localStorage.removeItem('gameslate.panels');
    } catch {
        /* Storage blocked (private mode): there are no legacy keys to clear. */
    }

    const { token, staleSetup } = parseUrlHash(window.location.hash);
    if (token) localStorage.setItem(STORAGE_KEYS.pairingToken, token);
    if (token || staleSetup) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    return token ? { token } : {};
}
