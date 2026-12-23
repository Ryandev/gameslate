import debug from 'debug';
import type { HeightsData } from '@gameslate/sdk';
import {
    HEIGHT_DARK,
    HEIGHT_LIGHT,
    HEIGHT_MID,
    SHADE_KNEE,
    WALL_NEAR_DIVISOR,
    rgbOf,
} from './height-shade.js';

/*
 * The ground shaded by height relative to the player, and the near walls, in WebGL2 (MAP-65 to
 * MAP-69). The geometry goes to the card once (`uploadHeights`); a new player height is one
 * uniform and a redraw (`drawHeights`), which is why a climb never rebuilds the map (MAP-67).
 * The shader runs height-shade.ts's maths, written from its constants.
 */

const log = debug('gameslate:map-heights');

const vec3 = (hex: string): string => {
    const [r, g, b] = rgbOf(hex);
    return `vec3(${r / 255}, ${g / 255}, ${b / 255})`;
};
/* GLSL wants a float literal */
const float = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const GROUND_VERTEX = `#version 300 es
in vec3 a_pos;
uniform vec2 u_view;
out float v_h;
void main() {
    v_h = a_pos.z;
    vec2 p = a_pos.xy / u_view;
    gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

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

export const WALL_VERTEX = `#version 300 es
in vec4 a_pos;
uniform vec2 u_view;
out vec2 v_span;
void main() {
    v_span = a_pos.zw;
    vec2 p = a_pos.xy / u_view;
    gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

/* a wall is drawn when its span of heights is within the near band of the player (isWallNear) */
export const WALL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_span;
uniform float u_you;
uniform float u_reach;
out vec4 o_color;
void main() {
    float band = u_reach / ${float(WALL_NEAR_DIVISOR)};
    if (max(max(v_span.x - u_you, u_you - v_span.y), 0.0) > band) discard;
    o_color = vec4(1.0);
}
`;

export interface HeightsGl {
    gl: WebGL2RenderingContext;
    ground: WebGLProgram;
    wall: WebGLProgram;
    groundBuffer: WebGLBuffer;
    wallBuffer: WebGLBuffer;
    groundVertices: number;
    wallVertices: number;
}

export interface HeightsView {
    /** the height everything is relative to (MAP-70) */
    you: number;
    reach: number;
    vbW: number;
    vbH: number;
}

function program(
    gl: WebGL2RenderingContext,
    vertex: string,
    fragment: string,
): WebGLProgram | null {
    const compile = (type: number, source: string) => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
        log('shader did not compile: %s', gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
    };
    const vs = compile(gl.VERTEX_SHADER, vertex);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!prog || !vs || !fs) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (gl.getProgramParameter(prog, gl.LINK_STATUS)) return prog;
    log('program did not link: %s', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
}

/** GL objects for the canvas, or null on a device with no WebGL2 (MAP-72: the SVG is drawn). */
export function createHeightsGl(canvas: HTMLCanvasElement): HeightsGl | null {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true });
    if (!gl) return null;
    const ground = program(gl, GROUND_VERTEX, GROUND_FRAGMENT);
    const wall = program(gl, WALL_VERTEX, WALL_FRAGMENT);
    const groundBuffer = gl.createBuffer();
    const wallBuffer = gl.createBuffer();
    if (!ground || !wall || !groundBuffer || !wallBuffer) return null;
    return { gl, ground, wall, groundBuffer, wallBuffer, groundVertices: 0, wallVertices: 0 };
}

export function deleteHeightsGl(st: HeightsGl): void {
    st.gl.deleteBuffer(st.groundBuffer);
    st.gl.deleteBuffer(st.wallBuffer);
    st.gl.deleteProgram(st.ground);
    st.gl.deleteProgram(st.wall);
}

/* a wall's two ends, each x, y, bottom, top */
function wallVertices(walls: Float32Array): Float32Array {
    const count = walls.length / 6;
    const out = new Float32Array(count * 8);
    for (let w = 0; w < count; w++) {
        const [x1, y1, x2, y2, bottom, top] = walls.subarray(w * 6, w * 6 + 6);
        out.set(
            [x1 ?? 0, y1 ?? 0, bottom ?? 0, top ?? 0, x2 ?? 0, y2 ?? 0, bottom ?? 0, top ?? 0],
            w * 8,
        );
    }
    return out;
}

/** Sends the geometry to the card, once per drawing. */
export function uploadHeights(st: HeightsGl, data: HeightsData): void {
    const { gl } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.groundBuffer);
    /* a triangle's 9 numbers are its 3 corners' x, y, height: the buffer as it is */
    gl.bufferData(gl.ARRAY_BUFFER, data.triangles, gl.STATIC_DRAW);
    st.groundVertices = data.triangles.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.wallBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, wallVertices(data.walls), gl.STATIC_DRAW);
    st.wallVertices = (data.walls.length / 6) * 2;
}

const MAX_DPR = 2;
const MIN_CANVAS_PX = 256;
const MAX_CANVAS_PX = 2048;
const FALLBACK_CSS_PX = 600;
const canvasPx = (cssPx: number, dpr: number) =>
    Math.max(MIN_CANVAS_PX, Math.min(MAX_CANVAS_PX, Math.round((cssPx || FALLBACK_CSS_PX) * dpr)));

function fitCanvas(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const w = canvasPx(canvas.clientWidth, dpr);
    const h = canvasPx(canvas.clientHeight, dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
}

function bindAttribute(st: HeightsGl, prog: WebGLProgram, buffer: WebGLBuffer, size: number): void {
    const { gl } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const at = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
}

function setUniforms(st: HeightsGl, prog: WebGLProgram, view: HeightsView): void {
    const { gl } = st;
    gl.uniform2f(gl.getUniformLocation(prog, 'u_view'), view.vbW, view.vbH);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_you'), view.you);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_reach'), view.reach);
}

/** One frame: the ground, then the near walls over it. Sends no geometry. */
export function drawHeights(st: HeightsGl, canvas: HTMLCanvasElement, view: HeightsView): void {
    const { gl } = st;
    fitCanvas(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    /* LEQUAL, not LESS: ground so far off that its depth rounds to 1 is still drawn */
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(st.ground);
    setUniforms(st, st.ground, view);
    bindAttribute(st, st.ground, st.groundBuffer, 3);
    gl.drawArrays(gl.TRIANGLES, 0, st.groundVertices);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(st.wall);
    setUniforms(st, st.wall, view);
    bindAttribute(st, st.wall, st.wallBuffer, 4);
    gl.drawArrays(gl.LINES, 0, st.wallVertices);
}
