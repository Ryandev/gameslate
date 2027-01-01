import type { MapLandmark } from '@mabelguide/sdk';
import { z } from 'zod';
import { ChatTurnSchema, ReplyActionSchema, type ReplyAction } from '../ai/llm.js';
import type { Asked } from '../prompt/prompt-data.js';

// Strictly separate, standalone optional panels — NEVER joined into a split screen.
// "reference" (Quick Reference: songs, cycle & form notes) only exists for games that ship one.
export type PanelId = 'map' | 'inventory' | 'missions' | 'reference' | 'chat';

export interface InventoryOptions {
    showCounters: boolean;
    showEquipment: boolean;
    showFieldManual?: boolean;
    equippedFirst: boolean;
    /** a found or held slot, and a found checklist row, leave the list (ITEMS-22) */
    hideFound: boolean;
}

export interface MissionsOptions {
    hideCompletedSideQuests: boolean;
    showPersonalNotes: boolean;
    /** finished chapters (or main quests) leave the list; the current one keeps its steps (MISSIONS-15) */
    hideFinishedChapters: boolean;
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
    /**
     * Who wrote the question: only the composer passes `typed`. Anything else (a chip, a list
     * entry's Ask, a reply's follow-up) is Mabel's wording, sent as data (CHAT-10).
     */
    asked?: Asked;
    /** The model to answer this one with (CompletionRequest.model). */
    model?: string | undefined;
}

/** Sends a question to the AI companion (chat panel, or a concise answer where chat is off). */
export type AskCompanion = (promptText: string, opts?: AskOptions) => Promise<void>;

export type WaypointAction = Extract<ReplyAction, { kind: 'waypoint' }>;

/** Where the daemon serves each game's registry data, from the plugin that carries it. */
export const REGISTRY_URL = '/registry';

/** The site's list of games, opened in the browser from the no-game page (SHELL-77). The site is
 * the one place the list is kept; tests/no-game-urls.test.ts holds this to the site's own files. */
export const GAMES_LIST_URL = 'https://mabelguide.github.io/mabelguide/#games';

/** The Discord invite the no-game page's "Ask on Discord" opens (SHELL-78): the site's own. */
export const DISCORD_URL = 'https://discord.gg/nb8NW72Skd';

export const PANEL_ORDER: PanelId[] = ['map', 'inventory', 'missions', 'reference', 'chat'];

export const STORAGE_KEYS = {
    activePanel: 'mabel.activePanel',
    settingsOpen: 'mabel.settingsOpen',
    mapOptions: 'mabel.mapOptions',
    inventoryOptions: 'mabel.inventoryOptions',
    missionsOptions: 'mabel.missionsOptions',
    chatOptions: 'mabel.chatOptions',
    lastGameId: 'mabel.lastGameId',
    /* no longer written (SHELL-23); the page removes an old one */
    lastState: 'mabel.lastState',
    completedPins: 'mabel.completedPins',
    customPins: 'mabel.customPins',
    /* the player's yes or no to "Keep the screen awake"; absent until they choose (SETTINGS-361) */
    stayAwake: 'mabel.stayAwake',
    /* the tabs the player switched off, the same for every game (SETTINGS-863) */
    hiddenTabs: 'mabel.hiddenTabs',
};

/** The plugin version whose rebuild toast the player dismissed for this game (SHELL-55). */
export function rebuildDismissedKey(gid: string): string {
    return `mabel.rebuildDismissed.${gid}`;
}

export function chatKeyForGame(gid: string | null): string {
    return `mabel.chat.${gid ?? '_none'}`;
}

export function eventsKeyForGame(gid: string | null): string {
    return `mabel.events.${gid ?? '_none'}`;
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
        /* Recovered: storage blocked (private mode) or a value that isn't JSON: treat as never saved. */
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

/**
 * Whether a location hash carries what an older link put there, which no longer applies: a screen
 * setup (`#panels=…`, `#role=…`) or a pairing token (`#token=…`, dropped 2026-12-12: nothing
 * checks one any more).
 */
export function isStaleHash(rawHash: string): boolean {
    const params = new URLSearchParams(rawHash.replace(/^#/, ''));
    return params.has('panels') || params.has('role') || params.has('token');
}

/**
 * Tidies what older versions left, once at startup: their saved keys, and an older link's hash,
 * stripped from the address bar so it isn't shared on.
 */
export function applyInitialUrl(): void {
    try {
        localStorage.removeItem('mabel.chat');
        localStorage.removeItem('mabel.events');
        /* every screen shows every page now: a saved choice of pages is dropped */
        localStorage.removeItem('mabel.panels');
        /* the pairing token is gone (2026-12-12): a device that saved one keeps no copy */
        localStorage.removeItem('mabel.pairingToken');
        /* Settings' pages replaced its open sections (2026-12-25, #546) */
        localStorage.removeItem(STORAGE_KEYS.settingsOpen);
    } catch {
        /* Recovered: storage blocked (private mode): there are no legacy keys to clear. */
    }
    if (isStaleHash(window.location.hash)) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }
}
