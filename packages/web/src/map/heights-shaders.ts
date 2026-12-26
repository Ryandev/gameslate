import {
    HEIGHT_DARK,
    HEIGHT_WALL,
    HEIGHT_LIGHT,
    HEIGHT_MID,
    SHADE_KNEE,
    WALL_NEAR_DIVISOR,
    rgbOf,
} from './height-shade.js';

/* The shader sources of heights-gl.ts, written from height-shade.ts's constants so the two can't drift. */

const vec3 = (hex: string): string => {
    const [r, g, b] = rgbOf(hex);
    return `vec3(${r / 255}, ${g / 255}, ${b / 255})`;
};
/* GLSL wants a float literal */
const float = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const GROUND_VERTEX = `#version 300 es
in vec3 a_pos;
uniform vec4 u_view;
out float v_h;
void main() {
    v_h = a_pos.z;
    vec2 p = (a_pos.xy - u_view.xy) / u_view.zw;
    gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

/* The variants a file that names cells is drawn by (MAP-110): a byte a corner (a wall: an instance)
 * says whether its triangle or wall is shown, and one not shown is discarded in the fragment
 * shader, before it writes colour or depth, so it can't hide the floor under it. */
const noCellHook = (what: string): never => {
    throw new Error(`heights shader: no ${what} to give a cell`);
};
const withOn = (source: string, after: string): string => {
    const out = source
        .replace(after, `${after}\nin float a_on;\nflat out float v_on;`)
        .replace('void main() {', 'void main() {\n    v_on = a_on;');
    return out === source ? noCellHook(after) : out;
};
const discardOff = (source: string): string => {
    const out = source
        .replace('precision highp float;', 'precision highp float;\nflat in float v_on;')
        .replace('void main() {', 'void main() {\n    if (v_on < 0.5) discard;');
    return out === source ? noCellHook('main') : out;
};

/* the grey is a function of the interpolated height, per pixel, so a slope shades without steps;
 * the depth is groundDepth(): |d| / (|d| + reach), so the floor nearest the player wins */
export const GROUND_FRAGMENT = `#version 300 es
precision highp float;
in float v_h;
uniform float u_you;
uniform float u_reach;
out vec4 o_color;
const vec3 MID = ${vec3(HEIGHT_MID)};
const vec3 LIGHT = ${vec3(HEIGHT_LIGHT)};
const vec3 DARK = ${vec3(HEIGHT_DARK)};
void main() {
    float d = v_h - u_you;
    float t = min(log(1.0 + abs(d) / (u_reach / ${float(SHADE_KNEE)})) / log(${float(SHADE_KNEE + 1)}), 1.0);
    o_color = vec4(mix(MID, d > 0.0 ? LIGHT : DARK, t), 1.0);
    gl_FragDepth = abs(d) / (abs(d) + u_reach);
}
`;

/* a wall is a strip as wide on the screen at every zoom (a line of WebGL's is one pixel whatever is
 * asked), square-ended so walls that meet join: its corners are made here from its two ends */
export const WALL_VERTEX = `#version 300 es
in vec2 a_from;
in vec2 a_to;
in vec2 a_heights;
uniform vec4 u_view;
uniform vec2 u_canvas;
uniform float u_half;
out vec2 v_span;
void main() {
    v_span = a_heights;
    vec2 from = (a_from - u_view.xy) / u_view.zw * u_canvas;
    vec2 to = (a_to - u_view.xy) / u_view.zw * u_canvas;
    vec2 along = to - from;
    along = length(along) > 0.0 ? normalize(along) : vec2(1.0, 0.0);
    vec2 across = vec2(-along.y, along.x);
    bool atEnd = gl_VertexID > 1;
    float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
    vec2 p = ((atEnd ? to : from) + (along * (atEnd ? 1.0 : -1.0) + across * side) * u_half) / u_canvas;
    gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

/* a wall is drawn when its span of heights is within the near band of the player (isWallNear) */
export const WALL_FRAGMENT = `#version 300 es
precision highp float;
const vec3 WALL = ${vec3(HEIGHT_WALL)};
in vec2 v_span;
uniform vec4 u_tint;
uniform float u_you;
uniform float u_reach;
out vec4 o_color;
void main() {
    float band = u_reach / ${float(WALL_NEAR_DIVISOR)};
    if (max(max(v_span.x - u_you, u_you - v_span.y), 0.0) > band) discard;
    o_color = vec4(WALL * u_tint.rgb, u_tint.a);
}
`;

export const GROUND_VERTEX_CELLS = withOn(GROUND_VERTEX, 'in vec3 a_pos;');
export const GROUND_FRAGMENT_CELLS = discardOff(GROUND_FRAGMENT);
export const WALL_VERTEX_CELLS = withOn(WALL_VERTEX, 'in vec2 a_heights;');
export const WALL_FRAGMENT_CELLS = discardOff(WALL_FRAGMENT);
