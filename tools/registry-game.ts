/*
 * One plugin game's registry entry from a spec: games/<id>/manifest.json, an empty hints.json if
 * there is none, the index.json entry, then channels.json's hashes. The CLI is
 * tools/registry-add-game.ts.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { GameManifestSchema } from '../packages/sdk/src/registry.js';
import { updateIndexEntry, writeJson } from '../games/timesplitters-2/tools/registry-files.js';
/* the Zelda builder runs last in `yarn registry:build`, so its channels.json is the canonical one */
import { updateChannels } from '../games/zelda/tools/index-channels.js';

export const RegistryGameSpecSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/, 'a game id is lower-case letters, digits and -'),
        title: z.string().min(1),
        subtitle: z.string().min(1),
        romIds: z.array(z.string().min(1)).default([]),
        nativeBuilds: z.array(z.string().min(1)).default([]),
        capabilities: z.array(z.string().min(1)).min(1),
        requiresStateSchema: z.number().int().positive().default(2),
        locations: z.record(z.string(), z.object({ name: z.string().min(1) }).strict()),
        items: z.record(z.string(), z.unknown()).default({}),
    })
    .strict();
export type RegistryGameSpec = z.infer<typeof RegistryGameSpecSchema>;

/** Writes the game's files and index entry, then rehashes channels.json; returns the file count hashed. */
export function addGame(registryDir: string, input: unknown): number {
    const spec = RegistryGameSpecSchema.parse(input);
    const dir = join(registryDir, 'games', spec.id);
    mkdirSync(dir, { recursive: true });
    const manifest = GameManifestSchema.parse({
        schemaVersion: 1,
        gameId: spec.id,
        requiresStateSchema: spec.requiresStateSchema,
        title: spec.title,
        capabilities: spec.capabilities,
        locations: spec.locations,
        items: spec.items,
    });
    writeJson(join(dir, 'manifest.json'), manifest);
    /* hints are written by hand or by a hint builder; never overwrite them */
    const hints = join(dir, 'hints.json');
    if (!existsSync(hints)) writeJson(hints, { schemaVersion: 1, gameId: spec.id, hints: [] });
    updateIndexEntry(registryDir, spec.id, {
        title: spec.title,
        subtitle: spec.subtitle,
        manifest: `games/${spec.id}/manifest.json`,
        hints: `games/${spec.id}/hints.json`,
        nativeBuilds: spec.nativeBuilds,
        romIds: spec.romIds,
    });
    return updateChannels(registryDir);
}
