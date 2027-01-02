import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    guardNotNull,
    type EnemyActor,
    type GameManifest,
    type MapLandmark,
} from '@mabelguide/sdk';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { floorOfWayBack } from './exitTap.js';
import { MapPanel } from './MapPanel.js';
import { withNextGoal } from './nextMark.js';
import { openPlaceOf } from './openPlace.js';
import { placeMarksOf } from './placeMarks.js';

/* A play test of 2026-12-28: Next on the way back (MAP-573), the wrong floor behind a door (MAP-574), and the mark
 * left behind by a live boss (MAP-575). */

const exit = (id: string, to: string, y = 0): MapLandmark =>
    pin(id, { kind: 'exit', label: id, opensPlace: to, world: [30, y, 30] } as never);
const floor = (id: string, landmarks: MapLandmark[]) => {
    const [layer] = oneLayerMap(landmarks).layers;
    guardNotNull(layer, 'the fixture map has a layer');
    return { ...layer, id };
};
const place = (name: string, ...layers: Array<ReturnType<typeof floor>>) => ({
    name,
    map: { ...oneLayerMap([]), layers },
});
const manifestOf = (locations: Record<string, ReturnType<typeof place>>): GameManifest =>
    ({ schemaVersion: 2, locations }) as never;

const world = manifestOf({
    town: place('Town', floor('t', [exit('gate', 'field')])),
    field: place('Field', floor('f', [exit('to_town', 'town'), exit('to_swamp', 'swamp')])),
    swamp: place('Swamp', floor('s', [exit('to_field', 'field')])),
    hills: place('Hills', floor('h', [exit('hill_town', 'town')])),
});

describe('MAP-573: Next is never marked on the way back', () => {
    const scopeFor = (step: { locationId: string; pinId?: string }) => {
        const gameState = state({ locationId: 'town', flags: { x: false } });
        const walkthrough = {
            chapters: [
                {
                    id: 'c',
                    title: 'C',
                    steps: [{ id: 's', title: 'Go', done: { flag: 'x' }, ...step }],
                },
            ],
        };
        return withNextGoal(
            {
                level: 'all',
                reveals: [],
                state: gameState,
                manifest: world,
                visited: new Set(),
                here: 'town',
            },
            { catalogue: { missions: [], walkthrough } } as never,
            true,
        );
    };
    const marked = (scope: ReturnType<typeof scopeFor>, shown: string) =>
        (world.locations[shown]?.map?.layers ?? [])
            .flatMap(l => l.landmarks)
            .filter(placeMarksOf(scope, shown, []).next)
            .map(lm => lm.id);

    it('not in the place the step’s own exit leads to', () => {
        const scope = scopeFor({ locationId: 'town', pinId: 'gate' });
        expect(scope.nextGoal).toEqual({ locationId: 'town', pinId: 'gate' });
        expect(marked(scope, 'field')).toEqual([]);
    });

    it('but still on the way there from anywhere else, and on the Whole map', () => {
        const scope = scopeFor({ locationId: 'town', pinId: 'gate' });
        expect(marked(scope, 'hills')).toEqual(['hill_town']);
        const onWholeMap = pin('place_1', { opensPlace: 'town' });
        expect(placeMarksOf(scope, 'field', []).next(onWholeMap)).toBe(true);
    });

    it('and as before where the step’s pin is no way out', () => {
        expect(marked(scopeFor({ locationId: 'town', pinId: 'chest' }), 'field')).toEqual([
            'to_town',
        ]);
    });
});

describe('MAP-574: a tapped exit opens the floor that leads back', () => {
    const cave = place('Cave', floor('2f', []), floor('1f', [exit('out', 'trail')]));
    const trail = place('Trail', floor('t', [exit('in', 'cave')]));
    const opens = (
        locations: Record<string, ReturnType<typeof place>>,
        from: string,
        id: string,
    ) => {
        const manifest = manifestOf(locations);
        const tapped = manifest.locations[from]?.map?.layers
            .flatMap(l => l.landmarks)
            .find(lm => lm.id === id);
        guardNotNull(tapped, `no exit ${id}`);
        return floorOfWayBack(manifest, {
            to: tapped.opensPlace ?? '',
            from: { placeId: from },
            exit: tapped,
        });
    };

    it('not the first listed; none named where nothing leads back', () => {
        expect(opens({ cave, trail }, 'trail', 'in')).toBe('1f');
        const shut = place('Cave', floor('2f', []), floor('1f', []));
        expect(opens({ cave: shut, trail }, 'trail', 'in')).toBeUndefined();
    });

    const temple = place(
        'Temple',
        floor('4f', []),
        floor('3f', [exit('hand_a', 'sands', 900), exit('hand_b', 'sands', 900)]),
        floor('1f', [exit('front', 'sands', 0)]),
    );
    const ways = [
        exit('high_a', 'temple', 700),
        exit('low', 'temple', 50),
        exit('high_b', 'temple', 760),
    ];
    it.each([
        ['low', '1f'],
        ['high_a', '3f'],
        ['high_b', '3f'],
    ])('several pair by height: %s opens %s', (id, floorId) => {
        expect(opens({ temple, sands: place('Sands', floor('s', ways)) }, 'sands', id)).toBe(
            floorId,
        );
    });

    it('one way in and several back: the lowest', () => {
        const sands = place('Sands', floor('s', [exit('low', 'temple', 50)]));
        expect(opens({ temple, sands }, 'sands', 'low')).toBe('1f');
    });

    it('more ways in than back: the last one stands for the rest', () => {
        const doors = place('Trail', floor('t', [exit('in', 'cave'), exit('up', 'cave', 90)]));
        expect(opens({ cave, trail: doors }, 'trail', 'up')).toBe('1f');
    });

    it('the Map is asked for that floor', () => {
        const setViewedArea = vi.fn();
        const m = {
            gameId: 'g',
            gameState: { locationId: 'trail' },
            manifest: manifestOf({ cave, trail }),
            shell: {
                setViewedArea,
                followMemo: {
                    now: { current: true },
                    resume: { current: false },
                    layer: { current: null },
                },
            },
            live: { showSpotlight: vi.fn() },
        } as never;
        openPlaceOf(m).open('cave', { placeId: 'trail' }, exit('in', 'cave'));
        expect(setViewedArea).toHaveBeenCalledWith(
            expect.objectContaining({
                locationId: 'cave',
                layerId: '1f',
                cameFrom: { placeId: 'trail' },
            }),
        );
    });
});

describe('MAP-575: the mark goes with the live boss', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const boss = (over: Partial<EnemyActor> = {}) =>
        ({ id: 'live', label: 'Odo', x: 70, y: 0, z: 70, boss: true, ...over }) as EnemyActor;
    const markedWith = (
        enemies: EnemyActor[],
        over: Partial<MapLandmark> = {},
        showNextMark = true,
    ) => {
        const gameState = state({ position: null, enemies, flags: { met: false } });
        const { container } = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        mapConfig: oneLayerMap([
                            pin('boss', {
                                label: 'Odo',
                                category: 'bosses',
                                world: [20, 0, 20],
                                ...over,
                            }),
                        ]),
                        pinCategories: [
                            { id: 'bosses', label: 'Bosses', shownByDefault: true, icon: 'key' },
                        ],
                        mapOptions: {
                            ...props().mapOptions,
                            showEnemies: true,
                            groupPinsBelowZoom: 0,
                            showNextMark,
                        },
                        nextPinId: 'boss',
                    })}
                />,
                scopeAt('left', { state: gameState }),
            ),
        );
        return [...container.querySelectorAll<HTMLElement>('.is-next-pin')].map(
            b => b.dataset.actorId ?? 'the pin',
        );
    };

    it('and to it alone, while the fight is on', () => {
        expect(markedWith([boss()])).toEqual(['live']);
        expect(markedWith([])).toEqual(['the pin']);
        expect(markedWith([boss({ label: 'Moth', boss: undefined })])).toEqual(['the pin']);
    });

    it('not for a pin the level keeps back, nor with the mark switched off', () => {
        expect(markedWith([boss()], { revealWhen: { flag: 'met' } })).toEqual(['the pin']);
        expect(markedWith([boss()], {}, false)).toEqual([]);
    });
});
