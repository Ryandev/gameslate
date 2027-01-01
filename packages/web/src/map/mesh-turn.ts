/*
 * How much larger than its box a 3D floor's canvas must be so that a turned floor is cut by the Map's
 * edge and not by the canvas's own (MAP-631). Straight, the floor fills its box; turned, its corners
 * leave it by an amount that depends on the yaw alone, so a map that isn't turned gets no extra pixels.
 */

/* Each side's padding is rounded up to this share of the box, so a turning gesture resizes the canvas
 * in a few steps and not on every frame. */
const STEP = 0.05;

export interface TurnPadding {
    /** per side, as a share of the view box's width and height */
    x: number;
    y: number;
}

/** What the turned view box leaves its straight box by, each side, as a share of that box. */
export function turnPadding(
    vbW: number,
    vbH: number,
    yawDeg: number,
    pitchDeg: number,
): TurnPadding {
    const rad = (yawDeg * Math.PI) / 180;
    const [cos, sin] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))];
    /* the shader squashes the depth axis by sin(pitch) (mesh-gl.ts) */
    const squash = Math.sin((pitchDeg * Math.PI) / 180);
    const halfX = (vbW * cos + vbH * sin) / 2;
    const halfY = ((vbW * sin + vbH * cos) / 2) * squash;
    const share = (half: number, whole: number) =>
        Math.max(0, Math.ceil(Math.max(0, half - whole / 2) / whole / STEP - 1e-9)) * STEP;
    return { x: share(halfX, vbW), y: share(halfY, vbH) };
}
