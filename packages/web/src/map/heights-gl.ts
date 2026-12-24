import debug from 'debug';
import { HEIGHTS_WALL_FLOATS, type HeightsData } from '@gameslate/sdk';
import type { MapPart } from './heights-part.js';
import {
    HEIGHT_DARK,
    HEIGHT_WALL,
    HEIGHT_LIGHT,
    HEIGHT_MID,
    SHADE_KNEE,
    WALL_NEAR_DIVISOR,
    rgbOf,
} from './height-shade.js';

/*
 * The ground shaded by height relative to the player, and the near walls, in WebGL2 (MAP-65 to
 * MAP-69). The geometry goes to the card once (`uploadHeights`); a new player height is one
 * uniform and a redraw (`drawHeights`), which is why a climb never rebuilds the map (MAP-67). Only
 * the part of the map on the screen is drawn (heights-part.ts), at the screen's own sharpness.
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
uniform vec4 u_view;
out float v_h;
void main() {
    v_h = a_pos.z;
    vec2 p = (a_pos.xy - u_view.xy) / u_view.zw;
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
uniform float u_you;
uniform float u_reach;
out vec4 o_color;
void main() {
    float band = u_reach / ${float(WALL_NEAR_DIVISOR)};
    if (max(max(v_span.x - u_you, u_you - v_span.y), 0.0) > band) discard;
    o_color = vec4(WALL, 1.0);
}
`;

/** how wide a wall is, in CSS pixels, at every zoom: thinner than the player's arrow's edge */
export const WALL_CSS_PX = 1.5;
const WALL_CORNERS = 4;

export interface HeightsGl {
    gl: WebGL2RenderingContext;
    ground: WebGLProgram;
    wall: WebGLProgram;
    groundBuffer: WebGLBuffer;
    wallBuffer: WebGLBuffer;
    groundVertices: number;
    walls: number;
}

export interface HeightsView {
    /** the height everything is relative to (MAP-70) */
    you: number;
    reach: number;
    /** the part of the map the canvas shows, in drawing units */
    part: MapPart;
    /** the canvas in device pixels, and how many of them a CSS pixel is */
    pxW: number;
    pxH: number;
    pxPerCss: number;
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
    return { gl, ground, wall, groundBuffer, wallBuffer, groundVertices: 0, walls: 0 };
}

export function deleteHeightsGl(st: HeightsGl): void {
    st.gl.deleteBuffer(st.groundBuffer);
    st.gl.deleteBuffer(st.wallBuffer);
    st.gl.deleteProgram(st.ground);
    st.gl.deleteProgram(st.wall);
}

/** Sends the geometry to the card, once per drawing. */
export function uploadHeights(st: HeightsGl, data: HeightsData): void {
    const { gl } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.groundBuffer);
    /* a triangle's 9 numbers are its 3 corners' x, y, height: the buffer as it is */
    gl.bufferData(gl.ARRAY_BUFFER, data.triangles, gl.STATIC_DRAW);
    st.groundVertices = data.triangles.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.wallBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.walls, gl.STATIC_DRAW);
    st.walls = data.walls.length / HEIGHTS_WALL_FLOATS;
}

function fitCanvas(canvas: HTMLCanvasElement, { pxW, pxH }: HeightsView): void {
    if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
    }
}

interface Attribute {
    name: string;
    size: number;
    /** where in a row of the buffer, and how long a row is, in floats */
    at: number;
    row: number;
    /** 1: a row is one instance's (a wall); 0: one corner's */
    perInstance: 0 | 1;
}
const GROUND_ATTRIBUTES: readonly Attribute[] = [
    { name: 'a_pos', size: 3, at: 0, row: 3, perInstance: 0 },
];
const WALL_ATTRIBUTES: readonly Attribute[] = [
    { name: 'a_from', size: 2, at: 0, row: HEIGHTS_WALL_FLOATS, perInstance: 1 },
    { name: 'a_to', size: 2, at: 2, row: HEIGHTS_WALL_FLOATS, perInstance: 1 },
    { name: 'a_heights', size: 2, at: 4, row: HEIGHTS_WALL_FLOATS, perInstance: 1 },
];
const FLOAT_BYTES = 4;

function bindAttributes(
    { gl }: HeightsGl,
    from: { program: WebGLProgram; buffer: WebGLBuffer },
    attributes: readonly Attribute[],
): void {
    gl.bindBuffer(gl.ARRAY_BUFFER, from.buffer);
    for (const a of attributes) {
        const at = gl.getAttribLocation(from.program, a.name);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(
            at,
            a.size,
            gl.FLOAT,
            false,
            a.row * FLOAT_BYTES,
            a.at * FLOAT_BYTES,
        );
        gl.vertexAttribDivisor(at, a.perInstance);
    }
}

function setUniforms(st: HeightsGl, prog: WebGLProgram, view: HeightsView): void {
    const { gl } = st;
    const { x, y, w, h } = view.part;
    gl.uniform4f(gl.getUniformLocation(prog, 'u_view'), x, y, w, h);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_you'), view.you);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_reach'), view.reach);
}

/** Waits until the card has drawn what it was sent: reading a pixel back is the one way to. */
export function finishDrawing({ gl }: HeightsGl): void {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}

/** One frame: the ground, then the near walls over it. Sends no geometry. */
export function drawHeights(st: HeightsGl, canvas: HTMLCanvasElement, view: HeightsView): void {
    const { gl } = st;
    fitCanvas(canvas, view);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    /* LEQUAL, not LESS: ground so far off that its depth rounds to 1 is still drawn */
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(st.ground);
    setUniforms(st, st.ground, view);
    bindAttributes(st, { program: st.ground, buffer: st.groundBuffer }, GROUND_ATTRIBUTES);
    gl.drawArrays(gl.TRIANGLES, 0, st.groundVertices);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(st.wall);
    setUniforms(st, st.wall, view);
    gl.uniform2f(gl.getUniformLocation(st.wall, 'u_canvas'), canvas.width, canvas.height);
    gl.uniform1f(gl.getUniformLocation(st.wall, 'u_half'), (WALL_CSS_PX / 2) * view.pxPerCss);
    bindAttributes(st, { program: st.wall, buffer: st.wallBuffer }, WALL_ATTRIBUTES);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, WALL_CORNERS, st.walls);
}
