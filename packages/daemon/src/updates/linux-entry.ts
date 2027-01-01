import { z } from 'zod';
import { PluginVersionSchema, Sha256Schema } from '@mabelguide/sdk';
import { linuxTarballUrl } from './release-fetch.js';
import { MAX_ZIP_BYTES, parseJson, signedBy, UpdateRefused } from './signed-files.js';

/*
 * A release's signed Linux entry, `linux-manifest.json` (docs/specs/linux-install.md, LINUXINSTALL-20
 * and 60): which tarball is this release's, by its size and sha256. The release tools make it
 * (tools/update-signing.mjs); tests/update-signing.test.ts signs there and checks here.
 */

/* Unlike the Windows manifest, a field this Mabel doesn't know is left alone: a later release may say
 * more, and the one installed must still be able to take it (LINUXINSTALL-58). */
const LinuxEntrySchema = z
    .object({
        format: z.literal(1),
        product: z.literal('mabel-linux'),
        version: PluginVersionSchema,
        serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        tarball: z.object({
            url: z.string(),
            size: z.number().int().min(1).max(MAX_ZIP_BYTES),
            sha256: Sha256Schema,
        }),
    })
    .refine(entry => entry.tarball.url === linuxTarballUrl(entry.version), 'its own release');
export type LinuxEntry = z.infer<typeof LinuxEntrySchema>;

/** The entry, its signature checked before any field is read. `release` is what the key statement
 * says: an entry made under a newer statement than that one is refused. */
export function checkLinuxEntry(
    file: { bytes: Buffer; signature: Buffer },
    release: { releaseKey: string; serial: number },
): LinuxEntry {
    if (!signedBy('linuxManifest', file.bytes, file.signature, release.releaseKey))
        throw new UpdateRefused('manifest-signature');
    const parsed = LinuxEntrySchema.safeParse(parseJson(file.bytes));
    if (!parsed.success || parsed.data.serial > release.serial)
        throw new UpdateRefused('manifest-invalid');
    return parsed.data;
}
