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
    isShown,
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
uniform float u_you;
uniform float u_reach;
out vec4 o_color;
void main() {
    float band = u_reach / ${float(WALL_NEAR_DIVISOR)};
    if (max(max(v_span.x - u_you, u_you - v_span.y), 0.0) > band) discard;
    o_color = vec4(WALL, 1.0);
}
`;

export const GROUND_VERTEX_CELLS = withOn(GROUND_VERTEX, 'in vec3 a_pos;');
export const GROUND_FRAGMENT_CELLS = discardOff(GROUND_FRAGMENT);
export const WALL_VERTEX_CELLS = withOn(WALL_VERTEX, 'in vec2 a_heights;');
export const WALL_FRAGMENT_CELLS = discardOff(WALL_FRAGMENT);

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
    /** the programs and masks of a file that names cells, made when one is uploaded */
    cells: {
        ground: WebGLProgram;
        wall: WebGLProgram;
        groundMask: WebGLBuffer;
        wallMask: WebGLBuffer;
    } | null;
    /** whether the file uploaded names cells, so the cell programs draw it */
    drawsCells: boolean;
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
    return {
        gl,
        ground,
        wall,
        groundBuffer,
        wallBuffer,
        groundVertices: 0,
        walls: 0,
        cells: null,
        drawsCells: false,
    };
}

export function deleteHeightsGl(st: HeightsGl): void {
    st.gl.deleteBuffer(st.groundBuffer);
    st.gl.deleteBuffer(st.wallBuffer);
    st.gl.deleteProgram(st.ground);
    st.gl.deleteProgram(st.wall);
    if (!st.cells) return;
    st.gl.deleteBuffer(st.cells.groundMask);
    st.gl.deleteBuffer(st.cells.wallMask);
    st.gl.deleteProgram(st.cells.ground);
    st.gl.deleteProgram(st.cells.wall);
}

/** The programs and masks for a file that names cells; false when the device can't make them. */
function ensureCells(st: HeightsGl): boolean {
    if (st.cells) return true;
    const ground = program(st.gl, GROUND_VERTEX_CELLS, GROUND_FRAGMENT_CELLS);
    const wall = program(st.gl, WALL_VERTEX_CELLS, WALL_FRAGMENT_CELLS);
    const groundMask = st.gl.createBuffer();
    const wallMask = st.gl.createBuffer();
    if (!ground || !wall || !groundMask || !wallMask) return false;
    st.cells = { ground, wall, groundMask, wallMask };
    return true;
}

/**
 * Sends the geometry to the card, once per drawing. False when the file names cells and the device
 * can't draw that (MAP-72: the SVG is drawn, which hides them); then nothing is drawn from it.
 */
export function uploadHeights(st: HeightsGl, data: HeightsData): boolean {
    const { gl } = st;
    st.drawsCells = data.cells !== null;
    if (data.cells && !ensureCells(st)) return false;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.groundBuffer);
    /* a triangle's 9 numbers are its 3 corners' x, y, height: the buffer as it is */
    gl.bufferData(gl.ARRAY_BUFFER, data.triangles, gl.STATIC_DRAW);
    st.groundVertices = data.triangles.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.wallBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.walls, gl.STATIC_DRAW);
    st.walls = data.walls.length / HEIGHTS_WALL_FLOATS;
    return true;
}

/**
 * Tells the card which cells are drawn (MAP-110): a byte a corner and a byte a wall, from the
 * slots of the file and `shown` (height-shade.ts's shownCells). The geometry is not sent again
 * (MAP-114); a file that names no cells has nothing to say.
 */
export function uploadShownCells(st: HeightsGl, data: HeightsData, shown: Uint8Array): void {
    const { gl } = st;
    const { cells } = data;
    if (!cells || !st.cells) return;
    const corners = new Uint8Array(cells.triangles.length * 3);
    cells.triangles.forEach((slot, t) => {
        corners.fill(isShown(slot, shown) ? 1 : 0, t * 3, t * 3 + 3);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, st.cells.groundMask);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, st.cells.wallMask);
    gl.bufferData(
        gl.ARRAY_BUFFER,
        Uint8Array.from(cells.walls, slot => (isShown(slot, shown) ? 1 : 0)),
        gl.DYNAMIC_DRAW,
    );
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

/* the mask a cell program reads: a byte as a float, 0 or 1 */
function bindMask(
    { gl }: HeightsGl,
    from: { program: WebGLProgram; buffer: WebGLBuffer; perInstance: 0 | 1 },
): void {
    gl.bindBuffer(gl.ARRAY_BUFFER, from.buffer);
    const at = gl.getAttribLocation(from.program, 'a_on');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 1, gl.UNSIGNED_BYTE, false, 0, 0);
    gl.vertexAttribDivisor(at, from.perInstance);
}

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
    const cells = st.drawsCells ? st.cells : null;
    const ground = cells?.ground ?? st.ground;
    const wall = cells?.wall ?? st.wall;
    gl.useProgram(ground);
    setUniforms(st, ground, view);
    bindAttributes(st, { program: ground, buffer: st.groundBuffer }, GROUND_ATTRIBUTES);
    if (cells) bindMask(st, { program: ground, buffer: cells.groundMask, perInstance: 0 });
    gl.drawArrays(gl.TRIANGLES, 0, st.groundVertices);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(wall);
    setUniforms(st, wall, view);
    gl.uniform2f(gl.getUniformLocation(wall, 'u_canvas'), canvas.width, canvas.height);
    gl.uniform1f(gl.getUniformLocation(wall, 'u_half'), (WALL_CSS_PX / 2) * view.pxPerCss);
    bindAttributes(st, { program: wall, buffer: st.wallBuffer }, WALL_ATTRIBUTES);
    if (cells) bindMask(st, { program: wall, buffer: cells.wallMask, perInstance: 1 });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, WALL_CORNERS, st.walls);
}
