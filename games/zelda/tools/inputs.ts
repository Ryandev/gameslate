import { z } from 'zod';
import { PyFloat } from '../../shared/tools/py.js';
import { readPyJson } from '../../shared/tools/py-json.js';

/* Collision geometry and actor spawns extracted from the player's oot.o2r / mm.o2r (local tier). */

const PyNumSchema = z.union([z.number(), z.instanceof(PyFloat)]);
const PointSchema = z.tuple([PyNumSchema, PyNumSchema]);
const LoopSchema = z.array(PointSchema);

const RoomSchema = z.object({
    loops: z.array(LoopSchema),
    med_y: PyNumSchema,
    min_y: PyNumSchema,
    max_y: PyNumSchema,
    cx: PyNumSchema,
    cz: PyNumSchema,
});

const SceneGeomSchema = z.object({
    bounds: z.tuple([PyNumSchema, PyNumSchema, PyNumSchema, PyNumSchema]),
    all_rooms: z.array(z.number().int()),
    rooms: z.record(z.string(), RoomSchema),
    water_loops: z.array(LoopSchema).default([]),
});

const GeomBundleSchema = z.object({
    oot: z.record(z.string(), SceneGeomSchema),
    mm: z.record(z.string(), SceneGeomSchema),
});

/* [actor id, x, y, z, params] */
const ActorEntrySchema = z.tuple([
    z.number().int(),
    PyNumSchema,
    PyNumSchema,
    PyNumSchema,
    z.number().int(),
]);
const SceneActorsSchema = z.record(z.string(), z.array(ActorEntrySchema));

const ActorsBundleSchema = z.object({
    oot: z.record(z.string(), SceneActorsSchema).default({}),
    mm: z.record(z.string(), SceneActorsSchema).default({}),
});

export type Point = z.infer<typeof PointSchema>;
export type Loop = z.infer<typeof LoopSchema>;
export type RoomGeom = z.infer<typeof RoomSchema>;
export type SceneGeom = z.infer<typeof SceneGeomSchema>;
export type GeomBundle = z.infer<typeof GeomBundleSchema>;
export type SceneActors = z.infer<typeof SceneActorsSchema>;
export type ActorsBundle = z.infer<typeof ActorsBundleSchema>;
export type Bank = keyof GeomBundle;

export const readGeomBundle = (path: string): GeomBundle =>
    GeomBundleSchema.parse(readPyJson(path));

/*
 * The actor dump is optional: without one (no path), maps carry only calibration landmarks. A
 * path that was given must exist. Its room keys are only looked up, so their order doesn't matter.
 */
export const readActorsBundle = (path: string | undefined): ActorsBundle =>
    path === undefined ? { oot: {}, mm: {} } : ActorsBundleSchema.parse(readPyJson(path, 'lookup'));
