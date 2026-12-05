/* Binary readers for TS2 Story paks: the P8CK archive, pad/data pathing nodes, .xbr sections. */

const P8CK_MAGIC = 'P8CK';
const DIR_ENTRY_BYTES = 12;

/* name.decode("ascii", "ignore").lower(): non-ASCII bytes vanish rather than fail. */
function asciiIgnoreLower(bytes: Buffer): string {
    return Buffer.from(bytes.filter(b => b < 0x80))
        .toString('latin1')
        .toLowerCase();
}

/** Files of a P8CK archive by lower-cased path; a later duplicate name wins. */
export function readP8ck(data: Buffer, label: string): Map<string, Buffer> {
    const magic = data.subarray(0, 4);
    if (magic.toString('latin1') !== P8CK_MAGIC) {
        throw new Error(
            `Unexpected pak magic in ${label}: ${JSON.stringify(magic.toString('latin1'))}`,
        );
    }
    const dirOff = data.readUInt32LE(4);
    const count = data.readUInt32LE(8);
    const strOff = data.readUInt32LE(12);
    const files = new Map<string, Buffer>();
    for (let i = 0; i < count; i++) {
        const base = dirOff + i * DIR_ENTRY_BYTES;
        const nameOff = strOff + data.readUInt32LE(base);
        const len = data.readUInt32LE(base + 4);
        const off = data.readUInt32LE(base + 8);
        const nul = data.indexOf(0, nameOff);
        /* bytes.find returns -1 when there is no NUL, which Python slices as "up to the last byte". */
        const end = nul === -1 ? data.length - 1 : nul;
        files.set(asciiIgnoreLower(data.subarray(nameOff, end)), data.subarray(off, off + len));
    }
    return files;
}

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

const PAD_HEADER_BYTES = 12;
const PAD_NODE_BYTES = 32;
const PAD_LINK_BYTES = 20;
const PAD_NODE_POS_OFFSET = 12;

function readPadNode(pad: Buffer, off: number): Vec3 {
    /* Full "<IIIfffII" record read, so a truncated node fails like struct.unpack_from. */
    pad.readUInt32LE(off + PAD_NODE_BYTES - 4);
    const p = off + PAD_NODE_POS_OFFSET;
    return { x: pad.readFloatLE(p), y: pad.readFloatLE(p + 4), z: pad.readFloatLE(p + 8) };
}

/** Pathing node positions: the main node table, then the optional extra table after the links. */
export function readPadNodes(pad: Buffer): Vec3[] {
    const nNodes = pad.readUInt32LE(4);
    const nLinks = pad.readUInt32LE(8);
    const nodes: Vec3[] = [];
    for (let i = 0; i < nNodes; i++)
        nodes.push(readPadNode(pad, PAD_HEADER_BYTES + i * PAD_NODE_BYTES));
    const extraOff = PAD_HEADER_BYTES + nNodes * PAD_NODE_BYTES + nLinks * PAD_LINK_BYTES;
    const nExtra = extraOff + 4 <= pad.length ? pad.readUInt32LE(extraOff) : 0;
    for (let i = 0; i < nExtra; i++)
        nodes.push(readPadNode(pad, extraOff + 4 + i * PAD_NODE_BYTES));
    return nodes;
}

export interface XbrVertex extends Vec3 {
    flags: number;
}

const SECTION_INDEX_STRIDE = 176;
const MESH_INFO_BACK_BYTES = 144;
const MESH_INFO_WORDS = 24;
/* Mesh-info word index of each mesh's descriptor: MainMesh, then SecondaryMesh. */
const MESH_BASES = [6, 11] as const;
const VERTEX_BYTES = 16;
const VERTEX_FLAGS_OFFSET = 13;

/** Section ids 1..n-1 that have data, each with its strip vertex lists (one per valid mesh). */
export interface XbrSection {
    id: number;
    meshes: XbrVertex[][];
}

function readMeshVertices(xbr: Buffer, vOff: number, nOff: number): XbrVertex[] | undefined {
    if (!(vOff > 0 && nOff > vOff && nOff <= xbr.length)) return undefined;
    const nv = Math.floor((nOff - vOff) / VERTEX_BYTES);
    if (nv < 3 || nOff + nv * VERTEX_BYTES > xbr.length) return undefined;
    const verts: XbrVertex[] = [];
    for (let k = 0; k < nv; k++) {
        const o = vOff + k * VERTEX_BYTES;
        verts.push({
            x: xbr.readFloatLE(o),
            y: xbr.readFloatLE(o + 4),
            z: xbr.readFloatLE(o + 8),
            flags: xbr.readUInt8(o + VERTEX_FLAGS_OFFSET),
        });
    }
    return verts;
}

function readSectionMeshes(xbr: Buffer, doff: number): XbrVertex[][] {
    const infoOff = doff - MESH_INFO_BACK_BYTES;
    /* "<24I" mesh info is read whole, as in the original. */
    xbr.readUInt32LE(infoOff + (MESH_INFO_WORDS - 1) * 4);
    const word = (i: number): number => xbr.readUInt32LE(infoOff + i * 4);
    const meshes: XbrVertex[][] = [];
    for (const base of MESH_BASES) {
        const verts = readMeshVertices(xbr, word(base + 1), word(base + 2));
        if (verts) meshes.push(verts);
    }
    return meshes;
}

export function readXbrSections(xbr: Buffer): XbrSection[] {
    /* The "<8I" header is read whole, so a short file fails like struct.unpack_from. */
    xbr.readUInt32LE(7 * 4);
    const idxOff = xbr.readUInt32LE(4);
    const nSec = Math.floor((xbr.length - idxOff) / SECTION_INDEX_STRIDE);
    const sections: XbrSection[] = [];
    for (let s = 1; s < nSec; s++) {
        const doff = xbr.readUInt32LE(idxOff + s * SECTION_INDEX_STRIDE);
        if (doff === 0 || doff < MESH_INFO_BACK_BYTES || doff > xbr.length) continue;
        sections.push({ id: s, meshes: readSectionMeshes(xbr, doff) });
    }
    return sections;
}
