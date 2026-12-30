import type { MapLayer } from '@mabelguide/sdk';
import type { PlanKind } from './plan-lines.js';

/*
 * The Map's three modes (MAP-211): the game's own picture alone (Render), the clean plan of its
 * rooms (Outline), and the picture with the plan's lines over it (Hybrid).
 */

export const MAP_MODES = ['render', 'outline', 'hybrid'] as const;
export type MapMode = (typeof MAP_MODES)[number];

export const MAP_MODE_LABEL: Readonly<Record<MapMode, string>> = {
    render: 'Render',
    outline: 'Outline',
    hybrid: 'Hybrid',
};

/**
 * The modes a level has: all three where it has a picture (a render or a mesh) as well as its
 * outline data, Render and Outline where the plan has no line for Hybrid to draw (MAP-240), Render
 * alone where it has a picture and no plan, or a plan of one plain box (MAP-588), none where it has no picture. One mode, or none, shows
 * no switch (MAP-218).
 */
export const modesFor = (hasPicture: boolean, plan: PlanKind): readonly MapMode[] => {
    if (!hasPicture) return [];
    /* a plan still loading keeps the modes, so the player's pick and the button stay (MAP-243) */
    if (plan === 'absent' || plan === 'blank') return ['render'];
    return plan === 'fills' ? ['render', 'outline'] : MAP_MODES;
};

/** The class the Map's viewport has over a picture (Render, Hybrid): its dots, arrow, pins and bars get a dark halo (MAP-219). */
export const viewportClass = (mode: MapMode, modes: readonly MapMode[]): string =>
    modes.length > 0 && mode !== 'outline' ? 'map-viewport is-over-picture' : 'map-viewport';

/** The mode shown: the player's pick if the level has it, else Render, as the Map opens (MAP-212). */
export function modeShown(modes: readonly MapMode[], picked: MapMode | undefined): MapMode {
    if (modes.length === 0) return 'outline';
    return picked && modes.includes(picked) ? picked : 'render';
}

/** The options with this mode picked; `preferRenderedMaps` goes beside it for an older app (MAP-212). */
export const withMapMode = <T extends object>(
    options: T,
    mapMode: MapMode,
): T & { mapMode: MapMode; preferRenderedMaps: boolean } => ({
    ...options,
    mapMode,
    preferRenderedMaps: mapMode !== 'outline',
});

/** What the player picked, of all the ways a map can open: a pick on a map that opens in Outline
 * (its layer's `opensAs`) is its own, so that neither changes the other (MAP-592). */
export interface MapModePicks {
    mapMode?: MapMode;
    outlineFirstMode?: MapMode;
}
type OpensAs = MapLayer['opensAs'];

/** The mode picked for a map that opens this way: Outline where it says so and nothing was picked (MAP-591). */
export const modePicked = (picks: MapModePicks, opensAs: OpensAs): MapMode | undefined =>
    opensAs === 'outline' ? (picks.outlineFirstMode ?? 'outline') : picks.mapMode;

/** The options with this mode picked on a map that opens this way (MAP-592). */
export const withModePicked = <T extends MapModePicks>(
    options: T,
    mode: MapMode,
    opensAs: OpensAs,
): T =>
    opensAs === 'outline' ? { ...options, outlineFirstMode: mode } : withMapMode(options, mode);

/**
 * Whether Hybrid's lines are drawn: in Hybrid, and flat. Tilted or turned they can't follow the
 * floor (the picture is then the mesh, standing up), so they are left out (MAP-213).
 */
export const hybridLinesOn = (mode: MapMode, tiltedOrTurned: boolean): boolean =>
    mode === 'hybrid' && !tiltedOrTurned;

/**
 * Whether a mesh is drawn lighter and sharp (MAP-216): in Render or Hybrid, and only a mesh that
 * is the floor's whole picture (no rendered picture of its own: Doom's). A pack that paints its
 * own pictures lifts them itself, and its mesh, drawn when tilted, is left as it is.
 */
export const meshLifted = (base: {
    hasMeshLayer: boolean;
    renderedMapUrl: string | null;
    mode: MapMode;
}): boolean => base.hasMeshLayer && !base.renderedMapUrl && base.mode !== 'outline';

/** The mode the bottom button goes to next, wrapping round the modes the level has. */
export function nextMode(modes: readonly MapMode[], current: MapMode): MapMode {
    const i = modes.indexOf(current);
    return modes[(i + 1) % modes.length] ?? current;
}
