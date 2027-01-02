import type { Camera3DAngles } from './map-projection.js';
import type { MapPoint } from './zoomPresets.js';

/*
 * What turning and tilting the map does to its drawing, as map-projection.ts and the shader do it: about
 * the drawing's own middle, the depth squashed by sin(pitch).
 *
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

const radians = (deg: number): number => (deg * Math.PI) / 180;

/** How wide and high the turned view box reaches, in its own units. */
function turnedReach(vbW: number, vbH: number, { yawDeg, pitchDeg }: Camera3DAngles) {
    const rad = radians(yawDeg);
    const [cos, sin] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))];
    return {
        width: vbW * cos + vbH * sin,
        /* the shader squashes the depth axis by sin(pitch) (mesh-gl.ts) */
        height: (vbW * sin + vbH * cos) * Math.sin(radians(pitchDeg)),
    };
}

/** How many times its straight box's width and height a turned map takes: never less than the box. */
export function turnedShare(
    vbW: number,
    vbH: number,
    angles: Camera3DAngles,
): { across: number; down: number } {
    const { width, height } = turnedReach(vbW, vbH, angles);
    return { across: Math.max(1, width / vbW), down: Math.max(1, height / vbH) };
}

/** Where the spot drawn at `at` under the angles `from` is drawn under `to`. A spot is on the plane the
 * map turns about: one higher or lower on a tilted map moves by a part of its height. */
export function turnedPoint(
    at: MapPoint,
    { from, to }: { from: Camera3DAngles; to: Camera3DAngles },
    { vbW, vbH }: { vbW: number; vbH: number },
): MapPoint {
    const rx = at.u - vbW / 2;
    const rz = (at.v - vbH / 2) / Math.sin(radians(from.pitchDeg));
    const turn = radians(to.yawDeg - from.yawDeg);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    return {
        u: vbW / 2 + rx * cos + rz * sin,
        v: vbH / 2 + (rz * cos - rx * sin) * Math.sin(radians(to.pitchDeg)),
    };
}

/** What the turned view box leaves its straight box by, each side, as a share of that box. */
export function turnPadding(
    vbW: number,
    vbH: number,
    yawDeg: number,
    pitchDeg: number,
): TurnPadding {
    const { width, height } = turnedReach(vbW, vbH, { yawDeg, pitchDeg });
    const share = (reach: number, whole: number) =>
        Math.max(0, Math.ceil(Math.max(0, reach - whole) / 2 / whole / STEP - 1e-9)) * STEP;
    return { x: share(width, vbW), y: share(height, vbH) };
}
