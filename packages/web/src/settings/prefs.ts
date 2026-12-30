import type { ChatOptions, InventoryOptions, MissionsOptions, PanelId } from './appConfig.js';
import { PANEL_ORDER } from './appConfig.js';
import { GROUP_BELOW_ZOOM } from '../map/map-clusters.js';
import { MAP_MODES, withMapMode, type MapMode } from '../map/map-mode.js';
import type { MapOptions } from '../map/map-types.js';
import { z } from 'zod';

/*
 * Per-device preferences as saved in localStorage, completed with defaults. Saved objects may come
 * from older versions of the app (or be hand-edited), so every field is optional on the way in and
 * a field of the wrong type counts as absent.
 */

const optBool = z.boolean().optional().catch(undefined);
/* Each saved object: its optional fields, or {} when the saved value isn't an object at all. */
const SavedMapOptionsSchema = z
    .object({
        /* until MAP-211 the pick was a yes or no: Drawn (yes, or nothing saved) or Outline (no) */
        preferRenderedMaps: optBool,
        mapMode: z
            .preprocess(v => (v === 'drawn' ? 'render' : v), z.enum(MAP_MODES))
            .optional()
            .catch(undefined),
        outlineFirstMode: z.enum(MAP_MODES).optional().catch(undefined),
        enable3dGestures: optBool,
        showUncollected: optBool,
        showSecrets: optBool,
        showCustomNotes: optBool,
        showNpcs: optBool,
        showEnemies: optBool,
        showEntryExits: optBool,
        hideCompleted: optBool,
        showWalkedTrail: optBool,
        showPlaceNames: optBool,
        showHealthBars: optBool,
        showLevelBar: optBool,
        levelBarChosen: optBool,
        showFloorExits: optBool,
        showNextMark: optBool,
        groupPinsBelowZoom: z
            .number()
            .min(GROUP_BELOW_ZOOM.min)
            .max(GROUP_BELOW_ZOOM.max)
            .optional()
            .catch(undefined),
        pinCategories: z.record(z.string(), z.boolean()).optional(),
        cellsLeft: z.record(z.string(), z.boolean()).optional().catch(undefined),
    })
    .catch({});
const SavedInventoryOptionsSchema = z
    .object({
        showCounters: optBool,
        showEquipment: optBool,
        showFieldManual: optBool,
        equippedFirst: optBool,
        hideFound: optBool,
    })
    .catch({});
const SavedMissionsOptionsSchema = z
    .object({
        hideCompletedSideQuests: optBool,
        showPersonalNotes: optBool,
        hideFinishedChapters: optBool,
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

export function activePanelFromSaved(saved: string | null): PanelId {
    return PANEL_ORDER.find(p => p === saved) ?? 'map';
}

/*
 * A saved name wins; before MAP-211 only a saved "no" meant Outline, the rest Drawn, now Render. The
 * old yes or no still counts where it disagrees with the name: an older app on this device wrote
 * it after the pick was made (MAP-212).
 */
function savedMapMode(saved: { mapMode?: MapMode; preferRenderedMaps?: boolean }): MapMode {
    const { mapMode, preferRenderedMaps } = saved;
    if (preferRenderedMaps === false) return 'outline';
    if (mapMode === undefined || (mapMode === 'outline' && preferRenderedMaps === true))
        return 'render';
    return mapMode;
}

const onUnlessOff = (saved: boolean | undefined) => saved ?? true;

/* The whole object is saved on any change, so a saved `true` alone may be a default: on only where
 * the player set it (MAP-360, MAP-361). */
function levelBarFromSaved(saved: { showLevelBar?: boolean; levelBarChosen?: boolean }) {
    const chosen = saved.levelBarChosen === true;
    return {
        showLevelBar: chosen && saved.showLevelBar === true,
        ...(chosen ? { levelBarChosen: true } : {}),
    };
}

export function mapOptionsFromSaved(raw: unknown): MapOptions {
    const saved = SavedMapOptionsSchema.parse(raw);
    return withMapMode(
        {
            enable3dGestures: saved.enable3dGestures ?? true,
            showUncollected: saved.showUncollected ?? true,
            showSecrets: saved.showSecrets ?? true,
            showCustomNotes: saved.showCustomNotes ?? true,
            showNpcs: saved.showNpcs ?? true,
            showEnemies: saved.showEnemies ?? true,
            showEntryExits: saved.showEntryExits ?? true,
            hideCompleted: saved.hideCompleted ?? false,
            showWalkedTrail: saved.showWalkedTrail ?? true,
            showPlaceNames: saved.showPlaceNames ?? true,
            showHealthBars: onUnlessOff(saved.showHealthBars),
            ...levelBarFromSaved(saved),
            showFloorExits: onUnlessOff(saved.showFloorExits),
            showNextMark: onUnlessOff(saved.showNextMark),
            groupPinsBelowZoom: saved.groupPinsBelowZoom ?? GROUP_BELOW_ZOOM.default,
            ...(saved.outlineFirstMode ? { outlineFirstMode: saved.outlineFirstMode } : {}),
            ...(saved.pinCategories ? { pinCategories: saved.pinCategories } : {}),
            ...(saved.cellsLeft ? { cellsLeft: saved.cellsLeft } : {}),
        },
        savedMapMode(saved),
    );
}

export function inventoryOptionsFromSaved(raw: unknown): InventoryOptions {
    const saved = SavedInventoryOptionsSchema.parse(raw);
    return {
        showCounters: saved.showCounters ?? true,
        showEquipment: saved.showEquipment ?? true,
        showFieldManual: saved.showFieldManual ?? true,
        equippedFirst: saved.equippedFirst ?? true,
        hideFound: saved.hideFound ?? false,
    };
}

export function missionsOptionsFromSaved(raw: unknown): MissionsOptions {
    const saved = SavedMissionsOptionsSchema.parse(raw);
    return {
        hideCompletedSideQuests: saved.hideCompletedSideQuests ?? false,
        showPersonalNotes: saved.showPersonalNotes ?? true,
        hideFinishedChapters: saved.hideFinishedChapters ?? false,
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
