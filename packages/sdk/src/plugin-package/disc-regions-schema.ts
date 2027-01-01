import { z } from 'zod';
import { DISC_REGIONS } from './disc-regions.js';

export const DiscRegionSchema = z.enum(DISC_REGIONS);
export type DiscRegion = z.infer<typeof DiscRegionSchema>;

/** A disc's serial, as its platform reads it from the disc ("SLES-01041"). */
export const DiscSerialSchema = z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,32}$/, 'a disc serial: letters, digits, ".", "_" or "-"');

const OtherRegionSchema = z
    .object({ region: DiscRegionSchema, serials: z.array(DiscSerialSchema).min(1).max(64) })
    .strict();

/** The discs of other regions a plugin knows its game has, by serial: never a guess. */
export const OtherRegionDiscsSchema = z
    .array(OtherRegionSchema)
    .max(DISC_REGIONS.length)
    .refine(
        list => new Set(list.map(l => l.region)).size === list.length,
        'each region is listed once',
    );

/** A game's two keys (DISC-24): the region its discs are read from, and the serials of the discs of
 * other regions it knows the game has, so a core says "this is the European disc" only from a
 * serial listed here. */
export const DISC_REGION_FIELDS = {
    region: DiscRegionSchema.optional(),
    otherRegions: OtherRegionDiscsSchema.optional(),
};
