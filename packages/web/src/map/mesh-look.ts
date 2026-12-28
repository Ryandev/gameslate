/*
 * How a textured mesh looks on the Map in Render and Hybrid (MAP-216): lighter than the game's own
 * dark lighting, and sharp close up. Kept apart from the shader and the draw so a test holds the
 * numbers and both read the same ones.
 */

/** Each colour channel c becomes c^GROUND_GAMMA: below 1 lifts the shadows most, leaves black and white where they are. */
export const GROUND_GAMMA = 0.72;

/** The exponent the shader gets: the lift for a lifted mesh, 1 (no change) for any other. */
export const gammaFor = (lifted: boolean): number => (lifted ? GROUND_GAMMA : 1);

/** The lift the fragment shader applies to a channel in 0 to 1 (its `pow`, in JS for the test). */
export const lightened = (channel: number, lifted = true): number => channel ** gammaFor(lifted);

/** The shader's line for the lift: its exponent is the `u_gamma` uniform. */
export const LIFT_GLSL = 'vec3 lit = pow(texel.rgb * v_color.rgb, vec3(u_gamma));';

/**
 * Close up a texel of a lifted mesh stays a hard square (Doom's textures are 64 px and linear
 * magnifying smears them); any other mesh keeps its blend, which suits a hi-res atlas.
 */
export const magFilterFor = (lifted: boolean): 'NEAREST' | 'LINEAR' =>
    lifted ? 'NEAREST' : 'LINEAR';
