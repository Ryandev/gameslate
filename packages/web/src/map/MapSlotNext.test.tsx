import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Walkthrough } from '@mabelguide/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { MapSlot, nextProps } from './MapSlot.js';
import { oneLayerMap, packData, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';

/* MAP-388, MAP-391: the app hands the Map the pin of the step Missions' NEXT shows. */

const walkthrough: Walkthrough = {
    chapters: [
        {
            id: 'c',
            title: 'Castle',
            locationId: 'temple',
            steps: [
                {
                    id: 'tooth',
                    title: 'Take the tooth',
                    text: 'It is in the Creature.',
                    done: { has: 'tooth' },
                    pinId: 'creature',
                },
            ],
        },
    ],
};

function slot(over: { locationId: string; withWalkthrough?: boolean }) {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
    );
    const p = mapPanelProps();
    const gameState = state({ position: null, locationId: over.locationId });
    const pack = packData({
        items: [{ id: 'tooth', label: 'Tooth of Vlad' }],
        ...(over.withWalkthrough === false ? {} : { walkthrough }),
    });
    const noop = () => undefined;
    const scope = scopeAt('all', { state: gameState, catalogue: pack.catalogue });
    const m = {
        prefs: { mapOptions: p.mapOptions, setMapOptions: noop },
        live: { positionRef: { current: null }, trailRef: { current: [] } },
        gameId: 'game',
        gameState,
        pack,
        pinRules: [],
        pinCategories: [],
        nav: { openPanelOptions: null, setOpenPanelOptions: noop },
        localAssets: {
            maps: new Set(),
            meshes: new Set(),
            navs: new Set(),
            rev: 0,
            imageExt: 'webp',
            actors: new Set(),
            icons: new Set(),
        },
        loc: {
            activeObjectiveIds: new Set(),
            activeObjectives: [],
            difficultyUnknown: false,
            placeTitle: 'Street',
        },
        locMap: oneLayerMap([pin('creature', { label: 'The Creature', world: [40, 0, 40] })]),
        pins: {
            manualDoneForGame: new Set(),
            customPinsForLocation: [],
            upsertPin: noop,
            deletePin: noop,
            togglePinDone: noop,
            resetManualPins: noop,
        },
        nudge: { dismissNudge: noop, runMapNudge: noop, continueNudgeInChat: noop },
        way: { plotRouteToLandmark: noop, plotRouteThrough: noop, setWaypointFromAction: noop },
        spot: { getSpotHint: () => null, askAiAboutSpot: () => Promise.resolve(null) },
        mapsBuild: null,
        actorNotes: undefined,
        collectibleLoad: { status: 'idle', bySet: {} },
        manifest: null,
        shell: {
            followMemo: {
                now: { current: false },
                press: { current: null },
                level: { current: null },
                game: { current: null },
                resume: { current: false },
                layer: { current: null },
            },
            cellFocus: null,
            leaveCellFocus: noop,
            markCellFocusApplied: noop,
        },
        spoilers: { scope },
    } as unknown as AppModel;
    const r = render(underSpoilers(<MapSlot m={m} place={{ title: 'Street' }} />, scope));
    return [...r.container.querySelectorAll('button.is-next-pin')].map(
        b => b.querySelector('.landmark-tag')?.textContent,
    );
}

describe('MapSlot: the pin NEXT names', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('MAP-388: marks the step’s pin on the place the step is in', () => {
        expect(slot({ locationId: 'temple' })).toEqual(['Next: The Creature']);
    });

    it('MAP-391: marks nothing on the map of another place than the step’s', () => {
        expect(slot({ locationId: 'cellar' })).toEqual([]);
    });

    it('MAP-392: marks nothing for a game with no walkthrough', () => {
        expect(slot({ locationId: 'temple', withWalkthrough: false })).toEqual([]);
    });
});

describe('SPOILERS-75: the app hands the Map the place of the step NEXT names', () => {
    it('the pin, its title and its place', () => {
        const gameState = state({ position: null, locationId: 'temple' });
        const pack = packData({ items: [{ id: 'tooth', label: 'Tooth' }], walkthrough });
        const scope = scopeAt('all', { state: gameState, catalogue: pack.catalogue });
        const m = { pack, gameState, spoilers: { scope } } as unknown as AppModel;
        expect(nextProps(m, null)).toEqual({
            nextPinId: 'creature',
            nextStepTitle: 'Take the tooth',
            nextPlaceId: 'temple',
        });
    });
});
