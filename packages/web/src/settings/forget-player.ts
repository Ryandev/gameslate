import { CHAT_DRAFT_KEY } from '../chat/draftKept.js';
import { GUIDE_TO_SHOW_KEY } from '../guides/guideToShow.js';
import { forgetKeptPacks } from '../hooks/usePackData.js';
import { AI_USAGE_KEY } from '../ai/llm-usage.js';
import { VIEWED_AREA_KEY } from '../hooks/viewedAreaSaved.js';
import { visitedKeyForGame } from '../hooks/useVisitedAreas.js';
import { forgetKeptMeshes } from '../map/mesh-gl.js';
import {
    chatKeyForGame,
    eventsKeyForGame,
    rebuildDismissedKey,
    STORAGE_KEYS,
} from './appConfig.js';

/*
 * What a device that finds itself unpaired must not keep (PAIRING-72): the player's own data from
 * the PC (pins and notes, completed pins, events, chat, the last game), and what the page holds in
 * memory of the PC (packs, meshes). The device's own preferences and its AI key stay: they are the
 * device owner's, not the PC's. Never done by reloading: with no primary device a reload claims.
 */

const PLAYER_KEYS: readonly string[] = [
    STORAGE_KEYS.lastGameId,
    STORAGE_KEYS.lastState,
    STORAGE_KEYS.completedPins,
    STORAGE_KEYS.customPins,
];
/* a key per game: what it starts with */
const PLAYER_PREFIXES: readonly string[] = [
    chatKeyForGame(''),
    eventsKeyForGame(''),
    visitedKeyForGame(''),
    rebuildDismissedKey(''),
];

/** Every other `mabel.` key the page writes: the device's own, kept (a test finds a new one
 * not named here or above). The AI settings, with the key, are named only in ai-settings.ts, the
 * one door to it, and are never listed or deleted here. */
export const DEVICE_KEYS: readonly string[] = [
    STORAGE_KEYS.activePanel,
    STORAGE_KEYS.settingsOpen,
    STORAGE_KEYS.mapOptions,
    STORAGE_KEYS.inventoryOptions,
    STORAGE_KEYS.missionsOptions,
    STORAGE_KEYS.chatOptions,
    STORAGE_KEYS.stayAwake,
    STORAGE_KEYS.hiddenTabs,
    AI_USAGE_KEY,
    'mabel.stayedAtAddress',
    'mabel.refOpen',
    'mabel.reloadedForBuild',
    'mabel.settings.dismissed',
    'mabel.spoilers',
    /* keys older pages wrote, which the page no longer reads */
    'mabel.hostnameAsked',
    'mabel.chat',
    'mabel.events',
    'mabel.panels',
    'mabel.pairingToken',
];

export const isPlayerKey = (key: string): boolean =>
    PLAYER_KEYS.includes(key) || PLAYER_PREFIXES.some(p => key.startsWith(p));

/** Deletes the player's data from this device and empties the page's caches of the PC. */
export function forgetPlayer(
    local: Storage = localStorage,
    session: Storage = sessionStorage,
): void {
    const keys: string[] = [];
    for (let i = 0; i < local.length; i++) {
        const key = local.key(i);
        if (key !== null && isPlayerKey(key)) keys.push(key);
    }
    for (const key of keys) local.removeItem(key);
    session.removeItem(VIEWED_AREA_KEY);
    session.removeItem(GUIDE_TO_SHOW_KEY);
    session.removeItem(CHAT_DRAFT_KEY);
    forgetKeptPacks();
    forgetKeptMeshes();
}
