import { describe, expect, it } from 'vitest';
import { GameManifestSchema, guardNotNull } from '@mabelguide/sdk';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { state } from '../testing/fixtures.js';
import { useMapWithSharedFloors } from './useMapWithSharedFloors.js';

/* MAP-501 (#794): the Map draws the viewed place's floors, or the player's own, then the shared ones. */

const own = oneLayerMap([]);
const [base] = own.layers;
guardNotNull(base, 'no layer');
const manifest = GameManifestSchema.parse({
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: { temple: { name: 'Temple', map: own } },
    sharedLayers: [{ ...base, id: 'whole' }],
    items: {},
});

describe('MAP-501: useMapWithSharedFloors', () => {
    it("adds the shared floors after the place's own, and leaves the manifest as it was", () => {
        const seen: string[][] = [];
        const Probe = () => {
            const m = useMapWithSharedFloors(
                { manifest, gameState: state({ locationId: 'temple' }), locMap: own },
                null,
            );
            seen.push(m?.layers.map(l => l.id) ?? []);
            return null;
        };
        render(<Probe />);
        expect(seen[0]).toEqual([base.id, 'whole']);
        expect(manifest.locations.temple?.map?.layers.map(l => l.id)).toEqual([base.id]);
    });
});
