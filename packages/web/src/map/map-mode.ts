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

/**
 * Whether Hybrid's lines are drawn: in Hybrid, and flat. Tilted or turned they can't follow the
 * floor (the picture is then the mesh, standing up), so they are left out (MAP-213).
 */
export const hybridLinesOn = (mode: MapMode, tiltedOrTurned: boolean): boolean =>
    mode === 'hybrid' && !tiltedOrTurned;

/** The mode the bottom button goes to next, wrapping round the modes the level has. */
export function nextMode(modes: readonly MapMode[], current: MapMode): MapMode {
    const i = modes.indexOf(current);
    return modes[(i + 1) % modes.length] ?? current;
}
