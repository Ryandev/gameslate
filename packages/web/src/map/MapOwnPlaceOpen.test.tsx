import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameManifestSchema, guardNotNull, type MapLandmark, type MapLayer } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { withSharedFloors } from '../session/sharedLayers.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { pos, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-499, MAP-509 (#794): on the player's own place, "Open map" is the way back to their own
 * floor with Follow on, and a shared floor picked with Follow on is shown whole. */

const layer = (id: string, over: Partial<MapLayer> = {}): MapLayer => ({
    id,
    name: id,
    priority: 1,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: ['a', 'b', 'c'].map((i, n) => ({
        id: `${id}${i}`,
        label: i,
        kind: 'calibration',
        world: [n + 1, 0, n + 1],
    })),
    ...over,
});
const own = { id: 'temple_pin', label: 'Temple', world: [60, 0, 60], opensPlace: 'temple' };
const world = [...layer('x').landmarks, own] as MapLandmark[];
const manifest = GameManifestSchema.parse({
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
    sharedLayers: [
        layer('whole', { priority: 0, yRange: [0, 100], name: 'Whole map', landmarks: world }),
    ],
    items: {},
});
const map = manifest.locations.temple?.map;
guardNotNull(map, 'the place has a map');

describe("MAP-499, MAP-509: the player's own place, and Follow, on a shared floor", () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    function panel() {
        const opened: string[] = [];
        const gameState = state({ position: pos(20, 5, 30), locationId: 'temple' });
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        positionRef: { current: pos(20, 5, 30) },
                        mapConfig: withSharedFloors(manifest, 'temple', map ?? props().mapConfig),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: () => true, open: id => opened.push(id) },
                    })}
                />,
                scopeAt('all', { state: gameState, here: 'temple' }),
            ),
        );
        const tabs = () => [...r.container.querySelectorAll<HTMLElement>('button.fl-btn')];
        const active = () => tabs().find(b => b.classList.contains('active'))?.textContent;
        const following = () => r.container.querySelector('.tool-btn.active') !== null;
        const zoomed = () =>
            r.container.querySelector('[aria-label$="back to the whole map"]') !== null;
        return { r, opened, tabs, active, following, zoomed };
    }

    it('Open map on the own place shows their own floor, with Follow on, and visits no place', () => {
        const t = panel();
        t.r.click(t.tabs().at(-1));
        expect(t.active()).toBe('Whole map');
        const pin = [...t.r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(
            b => b.textContent?.includes('Temple'),
        );
        t.r.click(pin);
        t.r.click(
            [...t.r.container.querySelectorAll('button')].find(b => b.textContent === 'Open map'),
        );
        expect(t.opened).toEqual([]);
        expect(t.active()).not.toBe('Whole map');
        expect(t.following()).toBe(true);
    });

    it('a shared floor picked with Follow on is shown whole with Follow off, and Follow returns with the own floor', () => {
        const t = panel();
        t.r.click(t.r.button('Follow'));
        expect(t.following()).toBe(true);
        t.r.click(t.tabs().at(-1));
        expect(t.active()).toBe('Whole map');
        expect(t.following()).toBe(false);
        expect(t.zoomed()).toBe(false);
        t.r.click(t.tabs()[0]);
        expect(t.active()).not.toBe('Whole map');
        expect(t.following()).toBe(true);
    });
});
