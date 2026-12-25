/*
 * How a textured mesh looks on the Map in Render and Hybrid (MAP-216): lighter than the game's own
 * dark lighting, and sharp close up. Kept apart from the shader and the upload so a test holds the
 * numbers and both read the same ones.
 */

/** Each colour channel c becomes c^GROUND_GAMMA: below 1 lifts the shadows most, leaves black and white where they are. */
export const GROUND_GAMMA = 0.72;

/** The lift the fragment shader applies to a channel in 0 to 1 (the shader's `pow`, in JS for the test). */
export const lightened = (channel: number): number => channel ** GROUND_GAMMA;

/** The shader's line for the lift, from the same constant. */
export const LIFT_GLSL = `vec3 lit = pow(texel.rgb * v_color.rgb, vec3(${GROUND_GAMMA.toFixed(2)}));`;

/**
 * The filters of the atlas: close up a texel stays a hard square (a mesh's textures are small,
 * Doom's 64 px, and linear magnifying smears them); zoomed out a texel is blended.
 */
export const ATLAS_FILTERS = { mag: 'NEAREST', min: 'LINEAR' } as const;
