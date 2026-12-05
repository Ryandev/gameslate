/*
 * Reads the Perfect Dark decomp's extracted JSON (tiles, pads, lang) and setup C files. Numbers
 * keep their Python type: a literal written with a point or exponent becomes a PyFloat, because
 * the Python builder's round() kept ints as ints and that shows in the emitted JSON.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PyFloat } from '../../shared/tools/py.js';
import { readPyJson } from '../../shared/tools/py-json.js';
import { requireLocalEnv } from '../../../tools/local-env.mjs';
import { pyStrip } from '../../shared/tools/py-text.js';

export const PD_SRC = requireLocalEnv(
    'PD_SRC',
    'a checkout of the Perfect Dark decomp, with its assets extracted',
);
const ASSETS = path.join(PD_SRC, 'src/assets/pal-final');

const PyNumSchema = z.union([z.number().int(), z.instanceof(PyFloat)]);

/* Floor heights and centroids are computed from these as Python ints, so they must be ints. */
const VertexSchema = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });
export type Vertex = z.infer<typeof VertexSchema>;

const TilesSchema = z.object({
    rooms: z.record(z.string(), z.array(z.object({ vertices: z.array(VertexSchema) }))),
});

const PadSchema = z.object({
    id: z.string(),
    pos: z.tuple([PyNumSchema, PyNumSchema, PyNumSchema]),
    room: z.number().int().nullish(),
});
export type Pad = z.infer<typeof PadSchema>;
const PadsFileSchema = z.object({ pads: z.array(PadSchema) });

const LangSchema = z.array(z.object({ id: z.string(), en: z.string().nullish() }));

/* Key order matters only for tile rooms, which readTileRooms checks itself. */
const readJson = (file: string): unknown => readPyJson(file, 'lookup');

/** Rooms in file order: a room's number is its position, so the order is load-bearing. */
export function readTileRooms(bg: string): Array<[string, Vertex[][]]> {
    const { rooms } = TilesSchema.parse(readJson(path.join(ASSETS, 'tiles', `${bg}.json`)));
    const entries = Object.entries(rooms);
    /* JavaScript hoists integer-like keys, which would renumber the rooms. */
    const hoisted = entries.find(([name]) => /^\d+$/.test(name));
    if (hoisted) throw new Error(`tiles/${bg}.json: integer-like room name ${hoisted[0]}`);
    return entries.map(([name, polys]) => [name, polys.map(p => p.vertices)]);
}

export function readPads(padCode: string): Pad[] {
    return PadsFileSchema.parse(readJson(path.join(ASSETS, 'pads', `${padCode}.json`))).pads;
}

/** Every pad of every level by id (pad ids carry their level prefix, so they don't collide). */
export function readAllPads(): Map<string, Pad> {
    const byId = new Map<string, Pad>();
    for (const file of readdirSync(path.join(ASSETS, 'pads'))) {
        if (!file.endsWith('.json')) continue;
        for (const pad of readPads(file.slice(0, -'.json'.length))) byId.set(pad.id, pad);
    }
    return byId;
}

/** Text id → English string, trimmed and without trailing full stops. */
export function readLangBank(bank: string): Map<string, string> {
    const entries = LangSchema.parse(
        readJson(path.join(ASSETS, 'lang', `${bank.toLowerCase()}.json`)),
    );
    return new Map(entries.map(e => [e.id, pyStrip(e.en ?? '').replace(/\.+$/, '')]));
}

/** The setup C source, with line endings translated as Python's text-mode open() does. */
export function readSetup(setupCode: string): string {
    const file = path.join(PD_SRC, 'src/setups', `setup${setupCode}.c`);
    return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
}
