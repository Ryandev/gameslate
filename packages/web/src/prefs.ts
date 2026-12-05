import type {
    ChatOptions,
    InventoryOptions,
    MissionsOptions,
    PanelId,
    PanelVisibility,
} from './appConfig.js';
import { PANEL_ORDER } from './appConfig.js';
import { GROUP_BELOW_ZOOM } from './map-clusters.js';
import type { MapOptions } from './map-types.js';
import { z } from 'zod';

/*
 * Per-device preferences as saved in localStorage, completed with defaults. Saved objects may come
 * from older versions of the app (or be hand-edited), so every field is optional on the way in and
 * a field of the wrong type counts as absent.
 */

const optBool = z.boolean().optional().catch(undefined);
/* Each saved object: its optional fields, or {} when the saved value isn't an object at all. */
const SavedPanelsSchema = z
    .object({
        map: optBool,
        inventory: optBool,
        missions: optBool,
        reference: optBool,
        chat: optBool,
    })
    .catch({});
const SavedMapOptionsSchema = z
    .object({
        preferRenderedMaps: optBool,
        enable3dGestures: optBool,
        showUncollected: optBool,
        showSecrets: optBool,
        showCustomNotes: optBool,
        showNpcs: optBool,
        showEnemies: optBool,
        showEntryExits: optBool,
        hideCompleted: optBool,
        showWalkedTrail: optBool,
        groupPinsBelowZoom: z
            .number()
            .min(GROUP_BELOW_ZOOM.min)
            .max(GROUP_BELOW_ZOOM.max)
            .optional()
            .catch(undefined),
        pinCategories: z.record(z.string(), z.boolean()).optional(),
    })
    .catch({});
const SavedInventoryOptionsSchema = z
    .object({
        showCounters: optBool,
        showEquipment: optBool,
        showFieldManual: optBool,
        equippedFirst: optBool,
    })
    .catch({});
const SavedMissionsOptionsSchema = z
    .object({
        hideCompletedSideQuests: optBool,
        showPersonalNotes: optBool,
    })
    .catch({});
const SavedChatOptionsSchema = z
    .object({
        hintTier: z
            .union([z.literal(1), z.literal(2), z.literal(3)])
            .optional()
            .catch(undefined),
        drawMapTrails: optBool,
        fastMode: optBool,
    })
    .catch({});

export function panelsFromSaved(raw: unknown): PanelVisibility {
    const saved = SavedPanelsSchema.parse(raw);
    const map = saved.map ?? true;
    const inventory = saved.inventory ?? true;
    const chat = saved.chat ?? true;
    return {
        map,
        inventory,
        /* a legacy 3-tab `{ map, inventory, chat }` device gets Missions when it had all three on */
        missions: saved.missions !== undefined ? saved.missions : Boolean(map && inventory && chat),
        reference: saved.reference ?? true,
        chat,
    };
}

export function activePanelFromSaved(saved: string | null): PanelId {
    return PANEL_ORDER.find(p => p === saved) ?? 'map';
}

export function mapOptionsFromSaved(raw: unknown): MapOptions {
    const saved = SavedMapOptionsSchema.parse(raw);
    return {
        preferRenderedMaps: saved.preferRenderedMaps ?? true,
        enable3dGestures: saved.enable3dGestures ?? true,
        showUncollected: saved.showUncollected ?? true,
        showSecrets: saved.showSecrets ?? true,
        showCustomNotes: saved.showCustomNotes ?? true,
        showNpcs: saved.showNpcs ?? true,
        showEnemies: saved.showEnemies ?? true,
        showEntryExits: saved.showEntryExits ?? true,
        hideCompleted: saved.hideCompleted ?? false,
        showWalkedTrail: saved.showWalkedTrail ?? true,
        groupPinsBelowZoom: saved.groupPinsBelowZoom ?? GROUP_BELOW_ZOOM.default,
        ...(saved.pinCategories ? { pinCategories: saved.pinCategories } : {}),
    };
}

export function inventoryOptionsFromSaved(raw: unknown): InventoryOptions {
    const saved = SavedInventoryOptionsSchema.parse(raw);
    return {
        showCounters: saved.showCounters ?? true,
        showEquipment: saved.showEquipment ?? true,
        showFieldManual: saved.showFieldManual ?? true,
        equippedFirst: saved.equippedFirst ?? true,
    };
}

export function missionsOptionsFromSaved(raw: unknown): MissionsOptions {
    const saved = SavedMissionsOptionsSchema.parse(raw);
    return {
        hideCompletedSideQuests: saved.hideCompletedSideQuests ?? false,
        showPersonalNotes: saved.showPersonalNotes ?? true,
    };
}

export function chatOptionsFromSaved(raw: unknown): ChatOptions {
    const saved = SavedChatOptionsSchema.parse(raw);
    return {
        hintTier: saved.hintTier ?? 2,
        drawMapTrails: saved.drawMapTrails ?? true,
        fastMode: saved.fastMode ?? false,
    };
}
