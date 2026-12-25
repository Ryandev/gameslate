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
 * outline, none to switch between where it has the one kind.
 */
export const modesFor = (hasPicture: boolean): readonly MapMode[] => (hasPicture ? MAP_MODES : []);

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
