import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    GameManifestSchema,
    guardNotNull,
    type LocationMapConfig,
    type MapLayer,
    type Position3D,
} from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { useLiveActors } from '../hooks/useLiveActors.js';
import { useMapLayer } from '../hooks/useMapLayer.js';
import { withPlaceLayers } from '../session/sharedLayers.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { pos, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-509 (#794): a shared floor (a picture of the world) is no floor of a place's own: it never
 * counts as one for heights, takes no live actor, partner or player arrow, and is never the floor
 * the Map opens on or moves to by itself. */

const layer = (id: string, over: Partial<MapLayer> = {}): MapLayer => ({
    id,
    name: id,
    priority: 1,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: ['a', 'b', 'c'].map((i, n) => ({ id: `${id}${i}`, label: i, world: [n, 0, n] })),
    ...over,
});

/* the place has one floor of its own (heights 0 to 10); the world floor is offered before it
 * by priority and takes in every height */
const placed = (): LocationMapConfig => {
    const m = withPlaceLayers(
        GameManifestSchema.parse({
            schemaVersion: 1,
            gameId: 'g',
            requiresStateSchema: 1,
            title: 'G',
            capabilities: [],
            locations: {
                temple: {
                    name: 'Temple',
                    map: {
                        viewBox: [100, 100],
                        hysteresisMs: 500,
                        layers: [layer('f1', { yRange: [0, 10] })],
                    },
                },
            },
            sharedLayers: [layer('whole', { priority: 0, yRange: [0, 100], name: 'Whole map' })],
            items: {},
        }),
    );
    const map = m.locations.temple?.map;
    guardNotNull(map, 'the place has a map');
    return map;
};

const actor = (id: string, y: number) => ({ id, label: id, x: 0, y, z: 0 });

describe('MAP-509: a shared floor is not a floor of the place', () => {
    function actorsOn(floor: 'f1' | 'whole') {
        const map = placed();
        const active = map.layers.find(l => l.id === floor);
        guardNotNull(active, 'the floor exists');
        const gameState = state({
            position: null,
            enemies: [actor('far_above', 500)],
            npcs: [actor('villager', 500)],
        });
        let seen: ReturnType<typeof useLiveActors> | undefined;
        const Probe = () => {
            seen = useLiveActors(
                gameState,
                { showEnemies: true, showNpcs: true },
                active,
                map.layers,
            );
            return null;
        };
        render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
        guardNotNull(seen, 'rendered');
        return seen;
    }

    it("counts only the place's own floors for height: a one-floor place shows an actor at any height", () => {
        const r = actorsOn('f1');
        expect(r.enemies.map(a => a.id)).toEqual(['far_above']);
        expect(r.npcs.map(a => a.id)).toEqual(['villager']);
    });

    it('takes no live enemy or NPC on the shared floor', () => {
        const r = actorsOn('whole');
        expect(r.enemies).toEqual([]);
        expect(r.npcs).toEqual([]);
    });

    function layerFor(at: Position3D | null) {
        const mapConfig = placed();
        const gameState = state({ position: at });
        const out: { current?: ReturnType<typeof useMapLayer> } = {};
        const Probe = () => {
            out.current = useMapLayer({ mapConfig, positionRef: { current: at }, gameState });
            return null;
        };
        render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
        guardNotNull(out.current, 'rendered');
        return out.current;
    }

    it('opens on a floor of the place, not the shared one that ranks first, with no position', () => {
        expect(layerFor(null).activeLayer.id).toBe('f1');
    });

    it("follows the player onto a floor of the place's own, though a shared floor holds their height", () => {
        const at = pos(1, 50, 1);
        expect(layerFor(at).activeLayer.id).toBe('f1');
        expect(layerFor(at).playerLayer.id).toBe('f1');
    });

    it('is a floor the player may pick', () => {
        const out = layerFor(null);
        act(() => out.setManualLayerId('whole'));
        expect(layerFor(null).floors.map(f => f.id)).toContain('whole');
    });
});

describe('MAP-509: partners and the player arrow on a shared floor', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('draws a partner on the place floor and none on the shared floor', () => {
        const gameState = state({
            position: pos(5, 5, 5),
            partners: [{ player: 2, locationId: 'temple', position: pos(6, 5, 6) }],
        });
        const r = render(<MapPanel {...props({ gameState, mapConfig: placed() })} />);
        const partners = () => r.container.querySelectorAll('.partner-pin').length;
        expect(partners()).toBe(1);
        /* the shared floor is listed after the place's own */
        const whole = [...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].at(-1);
        guardNotNull(whole, 'the shared floor has a button');
        r.click(whole);
        expect(r.container.querySelector('button.fl-btn.active')).toBe(whole);
        expect(partners()).toBe(0);
    });
});
