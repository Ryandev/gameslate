import type { PanelId, SharePreset } from '../appConfig.js';

const SHARE_PRESETS = [
    ['chat', 'Chat only'],
    ['map', 'Map only'],
    ['missions', 'Missions'],
    ['inventory', 'Inventory'],
    ['reference', 'Reference'],
    ['all', 'All panels'],
] as const;

/** The share presets this game offers: no "Map only" when it has no map. */
export function sharePresetsFor(panelAvailable: (p: PanelId) => boolean) {
    return SHARE_PRESETS.filter(([p]) => p === 'all' || panelAvailable(p));
}

/**
 * The preset to share: a choice saved for a game with that panel (Map only) falls back to all
 * panels in a game without it, so the link never opens a screen with nothing on it.
 */
export function offeredSharePreset(
    preset: SharePreset,
    panelAvailable: (p: PanelId) => boolean,
): SharePreset {
    return preset === 'all' || panelAvailable(preset) ? preset : 'all';
}
