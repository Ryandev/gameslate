import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';

/* The map panel mounted in jsdom: what it does on arrival, before any interaction. */

const noop = () => {};

function twoFloors() {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return { ...map, layers: [layer, { ...layer, id: 'f2', name: 'f2' }] };
}

function props(over: Partial<MapPanelProps> = {}): MapPanelProps {
    return {
        registryBaseUrl: '/registry',
        gameId: 'game',
        locationId: 'temple',
        mapConfig: oneLayerMap([pin('target', { world: [80, 0, 80] })]),
        positionRef: { current: null },
        trailRef: { current: [] },
        gameState: state({ position: null }),
        manualDoneForGame: new Set(),
        pinRules: [],
        pinCategories: [],
        unitsPerMeter: 1,
        customPinsForLocation: [],
        onUpsertCustomPin: noop,
        onDeleteCustomPin: noop,
        onTogglePinDone: noop,
        onResetManualPins: noop,
        activeObjectiveIds: new Set(),
        objectives: {},
        mapOptions: {
            showUncollected: true,
            showSecrets: true,
            showEntryExits: true,
            showWalkedTrail: false,
            groupPinsBelowZoom: 2,
        },
        onChangeMapOptions: noop,
        optionsOpen: false,
        onToggleOptions: noop,
        place: { title: 'Street', lastPlayed: false },
        onDismissNudgeCard: noop,
        onUpgradeNudge: noop,
        onClearOverlay: noop,
        onRequestNudge: noop,
        onPlotRouteToLandmark: noop,
        onPlotRouteThrough: noop,
        onTriggerWayfind: noop,
        onContinueNudgeInChat: noop,
        getSpotHint: () => null,
        onAskAiAboutSpot: () => Promise.resolve(null),
        ...over,
    };
}

describe('MapPanel on arrival', () => {
    beforeEach(() => {
        /* the floorplan SVG isn't needed here; a failed fetch leaves the raw map */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-01: names the place under its floor buttons (the maintainer, 2026-12-09)', () => {
        const r = render(
            <MapPanel
                {...props({ mapConfig: twoFloors(), place: { title: 'Street', lastPlayed: true } })}
            />,
        );
        expect(
            r.container.querySelector('.map-floors-and-place ~ .map-place-row .map-place-caption')
                ?.textContent,
        ).toBe('Last played · Street');
    });

    it('MAP-09: with no floor buttons, names the place in their corner, not a row below', () => {
        const r = render(
            <MapPanel {...props({ place: { title: 'Street', lastPlayed: false } })} />,
        );
        expect(r.container.querySelectorAll('.fl-btn')).toHaveLength(0);
        expect(
            r.container.querySelector('.map-floors-and-place > .map-place-caption')?.textContent,
        ).toBe('Street');
        expect(r.container.querySelector('.map-place-row')).toBeNull();
    });

    it('MAP-06: shows floor buttons only when there is more than one floor', () => {
        const one = render(<MapPanel {...props()} />);
        expect(one.container.querySelectorAll('.fl-btn')).toHaveLength(0);
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect([...r.container.querySelectorAll('.fl-btn')].map(b => b.textContent)).toEqual([
            'f1',
            'f2',
        ]);
    });

    /* Regression (MapPanel split, #11): the new-place reset ran after the spotlight focus and
     * zoomed straight back out, so "On Map" opened the whole map instead of the objective. */
    it('opens zoomed in on a spotlight that was set before it mounted', async () => {
        const r = render(
            <MapPanel
                {...props({ spotlight: { target: { landmarkId: 'target', label: 'T' }, seq: 1 } })}
            />,
        );
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).toMatch(/\bis-zoomed\b/);
    });

    it('opens on the whole map without one', async () => {
        const r = render(<MapPanel {...props()} />);
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).not.toMatch(/\bis-zoomed\b/);
    });
});
