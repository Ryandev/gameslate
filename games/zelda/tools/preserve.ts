import { z } from 'zod';
import type { Manifest } from './manifest.js';
import type { PyJson } from '../../shared/tools/py-json.js';

/*
 * Some landmarks (e.g. MM scene exits, grottos and freestanding Pieces of Heart) were added to the
 * published manifests by a separate pass, not by this builder. Carry over any landmark from the
 * existing file whose id this build didn't produce, so regenerating never silently drops them.
 */

/* z.record keeps the landmark's own key order, which a z.object would rewrite. */
const LandmarkSchema = z.record(z.string(), z.unknown());

const PreviousManifestSchema = z.object({
    locations: z
        .record(
            z.string(),
            z.object({
                map: z
                    .object({
                        layers: z
                            .array(
                                z.object({
                                    id: z.string(),
                                    landmarks: z.array(LandmarkSchema).default([]),
                                }),
                            )
                            .default([]),
                    })
                    .optional(),
            }),
        )
        .default({}),
});

/** Appends the previous manifest's foreign landmarks to `manifest` in place; returns how many. */
export function preserveExternalLandmarks(manifest: Manifest, previousJson: PyJson): number {
    const previous = PreviousManifestSchema.parse(previousJson);
    let kept = 0;
    for (const [locId, oldLoc] of Object.entries(previous.locations)) {
        const newLayers = manifest.locations[locId]?.map?.layers;
        if (!newLayers || !oldLoc.map) continue;
        const byId = new Map(newLayers.map(layer => [layer.id, layer]));
        for (const oldLayer of oldLoc.map.layers) {
            const layer = byId.get(oldLayer.id);
            if (!layer) continue;
            const have = new Set(layer.landmarks.map(lm => ('id' in lm ? lm.id : undefined)));
            for (const lm of oldLayer.landmarks) {
                if (have.has(lm['id'])) continue;
                layer.landmarks.push(lm);
                kept++;
            }
        }
    }
    return kept;
}
