import fs from 'node:fs';
import { z } from 'zod';
import { guard } from '@gameslate/sdk';
import { isKeptName } from './given-name.js';

/* `pairing.json` as the store reads it (docs/specs/pairing.md, PAIRING-26, 59, 139). */

const DeviceRecordSchema = z
    .object({
        id: z.string().regex(/^[0-9a-f]{16}$/),
        secretHash: z.string().regex(/^[0-9a-f]{64}$/),
        name: z.string().max(64),
        /* the typed name (PAIRING-139). Recovered: one put into the file by hand that breaks the
         * rule reads as none, for a bad name is no reason to unpair a device or stop the start */
        givenName: z.string().refine(isKeptName).optional().catch(undefined),
        pairedAt: z.number(),
        lastSeen: z.number(),
    })
    .strict();
export type DeviceRecord = z.infer<typeof DeviceRecordSchema>;

const PrimarySchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('pc'), claimedAt: z.number() }).strict(),
    z
        .object({
            kind: z.literal('device'),
            id: z.string().regex(/^[0-9a-f]{16}$/),
            claimedAt: z.number(),
        })
        .strict(),
]);
export type PrimaryRecord = z.infer<typeof PrimarySchema>;

const PairingFileSchema = z
    .object({
        devices: z.array(DeviceRecordSchema),
        primary: PrimarySchema.optional(),
        /* the one-time reset of a GameSlate paired before the primary device is done (PAIRING-66) */
        migrated: z.literal(true).optional(),
    })
    .strict();

/* No file is no device paired yet. One that can't be read is never taken as none: that would
 * unpair every device silently, so it stops the start and says what to do. */
export function readPairingFile(file: string): {
    devices: DeviceRecord[];
    primary?: PrimaryRecord;
    migrated: boolean;
} {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { devices: [], migrated: true };
        throw e;
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        /* Recovered: unparseable text becomes undefined, which fails the schema check below and
         * throws the can't-be-read error */
        json = undefined;
    }
    const parsed = PairingFileSchema.safeParse(json);
    guard(
        parsed.success,
        `GameSlate's paired devices (${file}) can't be read. Remove the file to unpair every device, then pair them again.`,
    );
    const { primary, devices } = parsed.data;
    /* a primary device with no record is a file edited by hand: never taken as "none", which would
     * hand GameSlate to the next device that loads it */
    guard(
        primary?.kind !== 'device' || devices.some(d => d.id === primary.id),
        `GameSlate's paired devices (${file}) name a primary device that isn't listed. Remove the file to start fresh, then pair them again.`,
    );
    return { ...parsed.data, migrated: parsed.data.migrated === true || primary !== undefined };
}
