import type { MapLayer } from '@gameslate/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { compileProgram, type ParsedMeshData } from './mesh-gl.js';

/*
 * Drawing a local-assets room mesh with WebGL: the GL objects for one canvas, uploading a layer's
 * mesh and atlas, and one frame. The vertex layout and uniforms match the shaders in mesh-gl.ts.
 */

export interface MeshGl {
    gl: WebGLRenderingContext;
    prog: WebGLProgram;
    vbo: WebGLBuffer;
    tex: WebGLTexture;
    loadedKey: string;
    opaqueVerts: number;
    xluVerts: number;
    atlasW: number;
    atlasH: number;
}

export interface MeshView {
    layer: MapLayer;
    vbW: number;
    vbH: number;
    angles: Camera3DAngles;
    pivotY: number;
}

const MAX_DPR = 2;
const MIN_CANVAS_PX = 256;
const MAX_CANVAS_PX = 2048;
const FALLBACK_CSS_PX = 600;
const DEFAULT_ATLAS_PX = 1024;
/* Flatter than this the mesh reads as a smear; the shader is clamped to it. */
const MIN_PITCH_DEG = 25;
const MAX_PITCH_DEG = 90;
/* Depth is normalised by the viewBox's larger side, but never by less than this (viewBox units). */
const MIN_DEPTH_SPAN = 1200;
/* Bytes per vertex: pos f32×3, uv f32×2, tile u16×4, colour u8×4, wrap u8×2 (+2 padding). */
const VERTEX_STRIDE_BYTES = 36;
const VERTEX_ATTRIBS = [
    { name: 'a_pos', size: 3, type: 'FLOAT', normalized: false, offset: 0 },
    { name: 'a_uv', size: 2, type: 'FLOAT', normalized: false, offset: 12 },
    { name: 'a_tile', size: 4, type: 'UNSIGNED_SHORT', normalized: false, offset: 20 },
    { name: 'a_color', size: 4, type: 'UNSIGNED_BYTE', normalized: true, offset: 28 },
    { name: 'a_wrap', size: 2, type: 'UNSIGNED_BYTE', normalized: false, offset: 32 },
] as const;

/** GL objects for the canvas, or null when WebGL (or the shader) is unavailable. */
export function createMeshGl(canvas: HTMLCanvasElement): MeshGl | null {
    const opts: WebGLContextAttributes = { antialias: true, alpha: true };
    const gl = canvas.getContext('webgl2', opts) ?? canvas.getContext('webgl', opts);
    if (!gl) return null;
    const prog = compileProgram(gl);
    const vbo = gl.createBuffer();
    const tex = gl.createTexture();
    if (!prog || !vbo || !tex) return null;
    return {
        gl,
        prog,
        vbo,
        tex,
        loadedKey: '',
        opaqueVerts: 0,
        xluVerts: 0,
        atlasW: DEFAULT_ATLAS_PX,
        atlasH: DEFAULT_ATLAS_PX,
    };
}

export function deleteMeshGl(st: MeshGl): void {
    st.gl.deleteBuffer(st.vbo);
    st.gl.deleteTexture(st.tex);
    st.gl.deleteProgram(st.prog);
}

export function uploadMesh(st: MeshGl, data: ParsedMeshData, key: string): void {
    const { gl } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.rawBuffer, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data.atlasBitmap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.loadedKey = key;
    st.opaqueVerts = data.opaqueVerts;
    st.xluVerts = data.xluVerts;
    st.atlasW = data.atlasBitmap.naturalWidth || DEFAULT_ATLAS_PX;
    st.atlasH = data.atlasBitmap.naturalHeight || DEFAULT_ATLAS_PX;
}

/** Forget the uploaded mesh, so a new layer never draws under the old layer's buffers. */
export function clearMesh(st: MeshGl): void {
    st.opaqueVerts = 0;
    st.xluVerts = 0;
}

const canvasPx = (cssPx: number, dpr: number) =>
    Math.max(MIN_CANVAS_PX, Math.min(MAX_CANVAS_PX, Math.round((cssPx || FALLBACK_CSS_PX) * dpr)));

/* The backing store follows the element's CSS size (capped), so the mesh stays sharp. */
function fitCanvas(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const w = canvasPx(canvas.clientWidth, dpr);
    const h = canvasPx(canvas.clientHeight, dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
}

function bindVertexAttribs(st: MeshGl): void {
    const { gl, prog } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.vbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    for (const a of VERTEX_ATTRIBS) {
        const loc = gl.getAttribLocation(prog, a.name);
        if (loc < 0) continue;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(
            loc,
            a.size,
            gl[a.type],
            a.normalized,
            VERTEX_STRIDE_BYTES,
            a.offset,
        );
    }
}

function setViewUniforms(st: MeshGl, view: MeshView): void {
    const { gl, prog } = st;
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const [a, b, tx, c, d, ty] = view.layer.affine;
    const scaleUv = Math.hypot(a, c) || Math.hypot(b, d) || 0.25;
    const yawRad = (view.angles.yawDeg * Math.PI) / 180;
    const pitchDeg = Math.max(MIN_PITCH_DEG, Math.min(MAX_PITCH_DEG, view.angles.pitchDeg));
    const pitchRad = (pitchDeg * Math.PI) / 180;
    gl.uniform4f(u('u_affine_ab_tx_c'), a, b, tx, c);
    gl.uniform2f(u('u_affine_d_ty'), d, ty);
    gl.uniform2f(u('u_view_box'), view.vbW, view.vbH);
    gl.uniform3f(
        u('u_pivot_and_scale'),
        view.pivotY,
        scaleUv,
        1.0 / Math.max(view.vbW, view.vbH, MIN_DEPTH_SPAN),
    );
    gl.uniform4f(
        u('u_angles'),
        Math.cos(yawRad),
        Math.sin(yawRad),
        Math.sin(pitchRad),
        Math.cos(pitchRad),
    );
    gl.uniform1i(u('u_atlas'), 0);
    gl.uniform2f(u('u_atlas_size'), st.atlasW, st.atlasH);
}

/* Opaque triangles with depth writes, then translucent ones blended over them without. */
function drawPasses(st: MeshGl): void {
    const { gl } = st;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (st.opaqueVerts > 0) gl.drawArrays(gl.TRIANGLES, 0, st.opaqueVerts);
    if (st.xluVerts > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, st.opaqueVerts, st.xluVerts);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
    }
}

/* Clear to transparent: the map's own background (the game's theme, dark) shows behind the mesh.
 * A fixed paper colour turned the tilted view white on a dark theme. */
function clearToBackground(gl: WebGLRenderingContext): void {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
}

/** One frame; with nothing loaded for the layer (yet) it clears rather than keep the last image. */
export function drawMesh(st: MeshGl, canvas: HTMLCanvasElement, view: MeshView): void {
    if (st.opaqueVerts + st.xluVerts === 0) {
        clearToBackground(st.gl);
        return;
    }
    fitCanvas(canvas);
    st.gl.viewport(0, 0, canvas.width, canvas.height);
    clearToBackground(st.gl);
    st.gl.useProgram(st.prog);
    bindVertexAttribs(st);
    setViewUniforms(st, view);
    drawPasses(st);
}
