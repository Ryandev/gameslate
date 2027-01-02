import type { GameManifest } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { renderHook } from '../testing/renderHook.js';
import {
    showAreaPin,
    useViewedArea,
    useViewedAreaOf,
    type ViewedAreaDeps,
} from './useViewedArea.js';

const lab = pin('lab_chest');
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 2,
    title: 'G',
    capabilities: ['location'],
    locations: {
        save_room: { name: 'Save Room', map: oneLayerMap([]) },
        lab: { name: 'Alchemy Laboratory', map: oneLayerMap([lab]) },
        crypt: { name: 'Crypt' },
    },
    items: {},
};

function deps(over: Partial<ViewedAreaDeps> = {}) {
    const setViewedArea = vi.fn();
    const showSpotlight = vi.fn();
    const d: ViewedAreaDeps = {
        gameId: 'g',
        gameState: state({
            locationId: 'save_room',
            position: pos(5, 5, 5),
            enemies: [{ id: 'bat', label: 'Bat', x: 1, y: 1, z: 1 }],
        }),
        manifest,
        hereName: 'Save Room',
        viewedArea: { gameId: 'g', locationId: 'lab', wasFollowing: true, layerId: 'f1' },
        setViewedArea,
        showSpotlight,
        resumeFollow: { current: false },
        resumeLayer: { current: null },
        homeMap: undefined,
        ...over,
    };
    return { d, setViewedArea, showSpotlight };
}

describe('useViewedArea', () => {
    it.each<[string, Partial<ViewedAreaDeps>]>([
        ['nothing asked for', { viewedArea: null }],
        [
            'an area asked for in another game',
            { viewedArea: { gameId: 'h', locationId: 'lab', wasFollowing: false } },
        ],
        [
            'the area the player is in',
            { viewedArea: { gameId: 'g', locationId: 'save_room', wasFollowing: false } },
        ],
        [
            'an area with no map',
            { viewedArea: { gameId: 'g', locationId: 'crypt', wasFollowing: false } },
        ],
        [
            'an area the game lacks',
            { viewedArea: { gameId: 'g', locationId: 'nowhere', wasFollowing: false } },
        ],
    ])("ITEMS-76: leaves the player's own map alone for %s", (_, over) => {
        const { result } = renderHook(() => useViewedArea(deps(over).d));
        expect(result.current).toBeNull();
    });

    it("ITEMS-77, MAP-310: reads the asked area's map and name, with none of the player's own place", () => {
        const { d } = deps();
        const { result } = renderHook(() => useViewedArea(d));
        const v = result.current;
        expect(v?.locationId).toBe('lab');
        expect(v?.mapConfig).toBe(manifest.locations['lab']?.map);
        expect(v?.place?.title).toBe('Alchemy Laboratory');
        expect(v?.place?.viewed?.tabs).toEqual([{ id: '', label: 'Save Room' }]);
        expect(v?.viewing?.layerId).toBe('f1');
        expect(v?.viewing?.hereName).toBe('Save Room');
    });

    it("MAP-310: draws nothing of the player's own place: no marker, trail, route or what is around them", () => {
        const { d } = deps();
        const { result } = renderHook(() => useViewedArea(d));
        const v = result.current;
        expect(v?.gameState?.locationId).toBe('lab');
        expect([v?.gameState?.position, v?.positionRef?.current]).toEqual([null, null]);
        expect([v?.gameState?.enemies, v?.trailRef?.current]).toEqual([[], []]);
        expect([v?.activeTrail, v?.customPinsForLocation]).toEqual([null, []]);
    });

    it('MAP-311: the way back forgets the area, clears the highlight and hands back the Follow it found', () => {
        const { d, setViewedArea, showSpotlight } = deps();
        const { result } = renderHook(() => useViewedArea(d));
        result.current?.place?.viewed?.onPick('');
        expect(setViewedArea).toHaveBeenCalledWith(null);
        expect(showSpotlight).toHaveBeenCalledWith(null);
        expect(d.resumeFollow.current).toBe(true);
        expect(d.resumeLayer.current).toBeNull();
    });

    it('MAP-311: Follow ends the visit with Follow on, though it was off before', () => {
        const { d, setViewedArea } = deps({
            viewedArea: { gameId: 'g', locationId: 'lab', wasFollowing: false },
        });
        const { result } = renderHook(() => useViewedArea(d));
        result.current?.viewing?.onFollow();
        expect(setViewedArea).toHaveBeenCalledWith(null);
        expect(d.resumeFollow.current).toBe(true);
    });
});

describe('showAreaPin', () => {
    it('ITEMS-76: asks for the area, highlights the pin there with no route sent to the daemon, and shows the Map', () => {
        const { d, setViewedArea, showSpotlight } = deps();
        const setActivePanel = vi.fn();
        showAreaPin({ ...d, setActivePanel, followNow: { current: true } }, 'lab', lab, 'f1');
        expect(setViewedArea).toHaveBeenCalledWith({
            gameId: 'g',
            locationId: 'lab',
            wasFollowing: true,
            layerId: 'f1',
        });
        /* no label: the Map names the pin as its level does (SPOILERS-76) */
        expect(showSpotlight).toHaveBeenCalledWith({ landmarkId: 'lab_chest', layerId: 'f1' });
        expect(setActivePanel).toHaveBeenCalledWith('map');
    });
});

describe('MAP-310, MAP-501: the tabs of a visited place', () => {
    it("hold the player's own place's floors and the shared ones, the Whole map among them", () => {
        const base = oneLayerMap([]).layers[0];
        if (!base) throw new Error('no layer');
        const withShared: GameManifest = {
            ...manifest,
            locations: {
                ...manifest.locations,
                save_room: {
                    name: 'Save Room',
                    map: { ...oneLayerMap([]), layers: [base, { ...base, id: 'f2' }] },
                },
            },
            sharedLayers: [{ ...base, id: 'whole', name: 'Whole map' }],
        };
        const { d } = deps({ manifest: withShared });
        const m = {
            gameId: d.gameId,
            gameState: d.gameState,
            manifest: withShared,
            loc: { placeTitle: 'Save Room' },
            shell: {
                viewedArea: d.viewedArea,
                setViewedArea: d.setViewedArea,
                followMemo: {
                    resume: d.resumeFollow,
                    layer: d.resumeLayer,
                    now: { current: false },
                },
            },
            live: { showSpotlight: d.showSpotlight },
            locMap: withShared.locations['save_room']?.map,
        } as never;
        const { result } = renderHook(() => useViewedAreaOf(m));
        expect(result.current?.place?.viewed?.tabs.map(t => t.id)).toEqual([
            base.id,
            'f2',
            'whole',
        ]);
    });
});
