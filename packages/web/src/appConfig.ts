import type { MapLandmark } from '@gameslate/sdk';
import { z } from 'zod';
import { ChatTurnSchema, ReplyActionSchema, type ReplyAction } from './llm.js';

// Strictly separate, standalone optional panels — NEVER joined into a split screen.
// "reference" (Quick Reference: songs, cycle & form notes) only exists for games that ship one.
export type PanelId = 'map' | 'inventory' | 'missions' | 'reference' | 'chat';

export interface PanelVisibility {
    map: boolean;
    inventory: boolean;
    missions: boolean;
    reference: boolean;
    chat: boolean;
}

export interface InventoryOptions {
    showCounters: boolean;
    showEquipment: boolean;
    showFieldManual?: boolean;
    equippedFirst: boolean;
}

export interface MissionsOptions {
    hideCompletedSideQuests: boolean;
    showPersonalNotes: boolean;
}

export interface ChatOptions {
    hintTier: 1 | 2 | 3;
    drawMapTrails: boolean;
    fastMode?: boolean;
}

export type SharePreset = 'chat' | 'map' | 'missions' | 'inventory' | 'reference' | 'all';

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
    panels: 'gameslate.panels',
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

export function serializePanelsHash(v: PanelVisibility): string {
    const on = PANEL_ORDER.filter(p => v[p]);
    if (on.length === PANEL_ORDER.length || on.length === 0) return '';
    return `#panels=${on.join(',')}`;
}

export interface UrlConfig {
    token?: string;
    panels?: PanelVisibility;
    /** a pre-panels bookmark (`#role=…`), migrated to `panels` */
    legacyRole?: string;
}

const ALL_PANELS: PanelVisibility = {
    map: true,
    inventory: true,
    missions: true,
    reference: true,
    chat: true,
};

function panelsForLegacyRole(role: string): PanelVisibility {
    const none = { map: false, inventory: false, missions: false, reference: false, chat: false };
    if (role === 'map-kiosk') return { ...none, map: true };
    if (role === 'hints') return { ...none, chat: true };
    return ALL_PANELS;
}

/** Reads `#token=…&panels=…` (or a legacy `#role=…`) from a location hash. */
export function parseUrlHash(rawHash: string): UrlConfig {
    const hash = rawHash.replace(/^#/, '');
    if (!hash) return {};
    const params = new URLSearchParams(hash);
    const rawToken = params.get('token')?.trim();
    const rawPanels = params.get('panels')?.trim();
    const legacyRole = params.get('role')?.trim();

    const out: UrlConfig = {};
    if (rawToken && /^[a-fA-F0-9]+$/.test(rawToken)) out.token = rawToken;
    if (legacyRole) out.legacyRole = legacyRole;

    if (rawPanels) {
        const parts = new Set(rawPanels.split(',').map(s => s.trim()));
        const vis: PanelVisibility = {
            map: parts.has('map'),
            inventory: parts.has('inventory'),
            missions: parts.has('missions'),
            reference: parts.has('reference'),
            chat: parts.has('chat'),
        };
        if (PANEL_ORDER.some(p => vis[p])) out.panels = vis;
    } else if (legacyRole) {
        out.panels = panelsForLegacyRole(legacyRole);
    }
    return out;
}

/**
 * Applies the page's URL hash once at startup: persists a token / panel choice, and strips the
 * token from the address bar so it isn't shared by accident.
 */
export function parseInitialUrlConfig(): { token?: string; panels?: PanelVisibility } {
    try {
        localStorage.removeItem('gameslate.chat');
        localStorage.removeItem('gameslate.events');
    } catch {
        /* Storage blocked (private mode): there are no legacy keys to clear. */
    }

    const { token, panels, legacyRole } = parseUrlHash(window.location.hash);
    if (token) localStorage.setItem(STORAGE_KEYS.pairingToken, token);
    if (panels) localStorage.setItem(STORAGE_KEYS.panels, JSON.stringify(panels));

    if (token || legacyRole) {
        const nextHash = panels ? serializePanelsHash(panels) : '';
        history.replaceState(
            null,
            '',
            window.location.pathname + window.location.search + nextHash,
        );
    }
    return { ...(token ? { token } : {}), ...(panels ? { panels } : {}) };
}
