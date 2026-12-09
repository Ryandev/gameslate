import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';

/* The map panel mounted in jsdom: what it does on arrival, before any interaction. */

const noop = () => {};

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
        standaloneSinglePanel: true,
        optionsInPage: false,
        place: { title: 'Street', lastPlayed: false },
        onOpenGlobalSettings: noop,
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

    it('names the place under its floor buttons (the maintainer, 2026-12-09)', () => {
        const r = render(<MapPanel {...props({ place: { title: 'Street', lastPlayed: true } })} />);
        expect(
            r.container.querySelector('.map-floors-and-place > .map-place-caption')?.textContent,
        ).toBe('Last played · Street');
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
