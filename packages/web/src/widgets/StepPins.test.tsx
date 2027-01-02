import type {
    GameState,
    MapLandmark,
    MapTrail,
    SpoilerLevel,
    Walkthrough as WalkthroughData,
    WalkthroughStep,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { LocationMap } from '../chat/nudge.js';
import { wayfinding } from '../map/wayfinding.js';
import { guideContext } from '../prompt/guide-context.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';

/* ITEMS-105: a step whose place has several pins with its id, through the real Next card, guide and
 * route: a castle with a hall for each of its sizes */

const GOAL = { locationId: 'castle', pinId: 'council' };
const council: WalkthroughStep = {
    id: 'council',
    title: 'Call the council',
    text: 'Go to the hall.',
    done: { flag: 'called' },
    pinId: 'council',
};
const walkthrough: WalkthroughData = {
    chapters: [
        {
            id: 'c',
            title: 'The castle',
            locationId: 'castle',
            steps: [council],
        },
    ],
};

type Over = Partial<MapLandmark>;
const ring = (x: number, over: Over = {}) => pin('council', { world: [x, 0, 50], ...over });
const SMALL_ONLY = { hiddenWhen: { flag: 'large' } };
const LARGE_ONLY = { hiddenWhen: { not: { flag: 'large' } } };

interface Hall {
    pin: MapLandmark;
    /** when the floor is in the Map's list */
    listed?: { flag: string };
}

const castleOf = (halls: readonly Hall[]) => {
    const base = oneLayerMap([]);
    return {
        ...base,
        layers: halls.flatMap((hall, nth) =>
            base.layers.map(floor => ({
                ...floor,
                id: `hall_${nth + 1}`,
                landmarks: [hall.pin],
                ...(hall.listed ? { revealWhen: hall.listed } : {}),
            })),
        ),
    };
};

/** The app's own routes, each noted by the floor and place it ends at. */
function routesFrom(now: GameState, locMap: LocationMap, went: string[]) {
    const sent = (trail: MapTrail | null) => {
        const stop = trail?.waypoints.at(-1);
        went.push(`route ${stop?.layerId} ${stop?.world[0]}`);
    };
    return wayfinding({
        gameState: now,
        positionRef: { current: null },
        locMap,
        customPinsForLocation: [],
        pinName: () => undefined,
        landmarkName: lm => lm.label,
        next: null,
        send: () => undefined,
        showSpotlight: () => undefined,
        broadcastTrail: sent,
        mapShown: true,
        activePanel: 'missions',
        setActivePanel: () => undefined,
        connectedClients: 1,
        flashToast: () => undefined,
        closeNudgeCard: () => undefined,
    });
}

/** The Next card with its "Show on map" pressed: the floor and place it went to, and its picture. */
function pressed(
    halls: readonly Hall[],
    { at = 'castle', level = 'left' }: { at?: string; level?: SpoilerLevel } = {},
) {
    const now: GameState = state({
        locationId: at,
        flags: { large: true, called: false, small: false },
    });
    const map = castleOf(halls);
    const locMap = at === 'castle' ? map : oneLayerMap([]);
    const went: string[] = [];
    const way = routesFrom(now, locMap, went);
    const scope = scopeAt(level, { state: now, visited: ['castle'], nextGoal: GOAL });
    const guide = guideContext({
        catalogue: undefined,
        gameId: 'g',
        localIcons: new Set(),
        imageExt: 'webp',
        gameState: now,
        scope,
        locMap,
        locationNames: { castle: { name: 'The castle', map } },
        routeTo: way.plotRouteToLandmark,
        showInArea: (_, lm, layerId) => went.push(`open ${layerId} ${lm.world[0]}`),
        ask: () => undefined,
        art: {
            rev: undefined,
            maps: new Set(map.layers.map(floor => floor.id)),
            actors: new Set(),
            actorNotes: null,
        },
    });
    const card = render(
        underSpoilers(
            <Walkthrough
                walkthrough={walkthrough}
                state={now}
                ctx={{}}
                guide={guide}
                shuffling="plain"
            />,
            scope,
        ),
    );
    const hint = card.button('Hint');
    if (hint) card.click(hint);
    const show = card.button(/Show on map/);
    if (show) card.click(show);
    const place = guide.stepArt?.(council, 'castle')?.place;
    const floor = /hall_\d/.exec(place?.url ?? '')?.[0];
    return { went, picture: `${floor} ${place?.at?.fu}` };
}

describe('ITEMS-105: of a step’s pins, the first the Map draws now', () => {
    it.each<[string, readonly Hall[]]>([
        ['the first is hidden', [{ pin: ring(20, SMALL_ONLY) }, { pin: ring(70, LARGE_ONLY) }]],
        [
            'the first is on a floor that isn’t listed',
            [
                { pin: ring(20), listed: { flag: 'small' } },
                { pin: ring(70), listed: { flag: 'large' } },
            ],
        ],
        [
            'the rings wait for Next to name them',
            [
                { pin: ring(20, { ...SMALL_ONLY, goal: GOAL }) },
                { pin: ring(70, { ...LARGE_ONLY, goal: GOAL }) },
            ],
        ],
    ])('ITEMS-105: %s: the button, its floor and the picture are the second’s', (_, halls) => {
        const second = { picture: 'hall_2 0.7' };
        expect(pressed(halls)).toEqual({ ...second, went: ['route hall_2 70'] });
        expect(pressed(halls, { at: 'town' })).toEqual({ ...second, went: ['open hall_2 70'] });
    });

    it('ITEMS-105: a pin the level keeps back is passed over, where the level does', () => {
        const halls = [
            { pin: ring(20, { revealWhen: { flag: 'small' } }) },
            { pin: ring(70, { revealWhen: { flag: 'large' } }) },
        ];
        expect(pressed(halls, { level: 'found' }).went).toEqual(['route hall_2 70']);
        /* "Where to go next" draws it, as a "?" */
        expect(pressed(halls, { level: 'left' }).went).toEqual(['route hall_1 20']);
    });

    it('ITEMS-105: both drawn: the first, as before', () => {
        expect(pressed([{ pin: ring(20) }, { pin: ring(70) }])).toEqual({
            picture: 'hall_1 0.2',
            went: ['route hall_1 20'],
        });
    });

    it('ITEMS-105: none drawn: no button, and the picture is the first’s, as before', () => {
        const halls = [{ pin: ring(20, SMALL_ONLY) }, { pin: ring(70, SMALL_ONLY) }];
        expect(pressed(halls)).toEqual({ picture: 'hall_1 0.2', went: [] });
        expect(pressed(halls, { at: 'town' })).toEqual({ picture: 'hall_1 0.2', went: [] });
    });

    it('ITEMS-105: one pin on an unlisted floor keeps its button, as before', () => {
        const halls = [{ pin: ring(20), listed: { flag: 'small' } }];
        expect(pressed(halls).went).toEqual(['route hall_1 20']);
    });
});
