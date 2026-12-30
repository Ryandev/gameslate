import type { Condition, GameManifest, MapLandmark, PinRule, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { cellMap, pin, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { playerPlaceOf } from './spoiler-scope.js';
import {
    pinAsNamed,
    pinAsShown,
    pinContextShown,
    pinHoldsShown,
    pinSpoilerView,
    inLayer,
    pinsToRoute,
    unseenPin,
} from './pinSpoilers.js';

/* the player is in the temple; the cellar is an area they haven't been to */
const here = state({
    locationId: 'temple',
    flags: { opened: true, shut: false, seen: false, b: false },
});
const sc = (
    level: SpoilerLevel,
    over: { rules?: PinRule[]; reveals?: string[]; visited?: string[] } = {},
) => ({
    scope: scopeAt(level, { reveals: over.reveals, visited: over.visited, state: here }),
    state: here,
    pinRules: over.rules ?? [],
    manualDoneForGame: undefined,
    pinCategories: [{ id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true }],
});
const view = (lm: MapLandmark, level: SpoilerLevel, over: Parameters<typeof sc>[1] = {}) =>
    pinSpoilerView(lm, 'temple', sc(level, over));

const chest = pin('chest', { collectedBy: { flag: 'shut' }, context: 'Holds the Bow' });
const opened = pin('opened_chest', { collectedBy: { flag: 'opened' } });
const door = pin('door', { kind: 'entry' });

describe('SPOILERS-12: a pin at each level', () => {
    it.each<[string, MapLandmark, SpoilerLevel, string]>([
        ['a found pin, level 1', opened, 'found', 'shown'],
        ['a thing to find not found, level 1', chest, 'found', 'withheld'],
        ['a thing to find not found, level 2: its name is drawn', chest, 'left', 'shown'],
        ['a door nobody finds, level 1', door, 'found', 'shown'],
        [
            "a pin whose reveal doesn't hold, level 2",
            pin('boss', { revealWhen: { flag: 'seen' } }),
            'left',
            'masked',
        ],
        [
            "a pin whose reveal doesn't hold, level 1",
            pin('boss', { revealWhen: { flag: 'seen' } }),
            'found',
            'withheld',
        ],
        [
            "a pin whose reveal doesn't hold, level 3",
            pin('boss', { revealWhen: { flag: 'seen' } }),
            'all',
            'shown',
        ],
        [
            'a door to an area not visited, level 2',
            pin('stairs', { area: 'cellar' }),
            'left',
            'masked',
        ],
        [
            'a door to an area not visited, level 1',
            pin('stairs', { area: 'cellar' }),
            'found',
            'withheld',
        ],
        [
            'a door to the area the player is in',
            pin('stairs', { area: 'temple' }),
            'found',
            'shown',
        ],
    ])('%s: %s', (_name, lm, level, expected) => {
        expect(view(lm, level)).toBe(expected);
    });

    it("a visited area's door is drawn, and a pin rule can name the area", () => {
        expect(view(pin('stairs', { area: 'cellar' }), 'left', { visited: ['cellar'] })).toBe(
            'shown',
        );
        const rules: PinRule[] = [{ id: 'r', match: { kind: 'exit' }, area: 'cellar' }];
        expect(view(pin('way', { kind: 'exit' }), 'left', { rules })).toBe('masked');
    });

    it.each<[string, Condition, string]>([
        ['met', { flag: 'opened' }, 'shown'],
        ['unmet', { flag: 'shut' }, 'masked'],
        ['unknown', { flag: 'never_read' }, 'masked'],
    ])('SPOILERS-46: an exit to an area whose reachedWhen is %s', (_n, reachedWhen, expected) => {
        const manifest: GameManifest = {
            schemaVersion: 1,
            gameId: 'game',
            requiresStateSchema: 2,
            title: 'Game',
            capabilities: ['location'],
            locations: { cellar: { name: 'Shadow Cellar', reachedWhen } },
            items: {},
        };
        const scope = scopeAt('left', { state: here, manifest, visited: [] });
        const c = { ...sc('left'), scope };
        expect(pinSpoilerView(pin('way', { kind: 'exit', area: 'cellar' }), 'temple', c)).toBe(
            expected,
        );
    });

    it("SPOILERS-30: a door to the area an attract demo plays before play isn't drawn", () => {
        const demo = { ...here, phase: 'title' as const };
        const scope = scopeAt('found', { state: demo, here: playerPlaceOf(demo, false) });
        const c = { ...sc('found'), scope, state: demo };
        expect(pinSpoilerView(pin('stairs', { area: 'temple' }), 'temple', c)).toBe('withheld');
    });

    it('SPOILERS-13: a revealed pin is drawn', () => {
        const boss = pin('boss', { revealWhen: { flag: 'seen' } });
        expect(view(boss, 'found', { reveals: ['pin:temple/boss'] })).toBe('shown');
    });

    it('a "?" pin keeps its place and kind, and nothing that names it', () => {
        const masked = unseenPin({
            ...chest,
            links: [],
            requiresObjective: 'o',
            tooltip: 'x',
        } as MapLandmark);
        expect(masked).toEqual({ id: 'chest', label: '?', world: chest.world, kind: 'objective' });
    });
});

describe("SPOILERS-19: a pin's context", () => {
    it('is drawn at level 2 unless its pack holds it back or it names something unseen', () => {
        expect(pinContextShown(chest, 'temple', sc('left'))).toBe(true);
        const held = { ...chest, contextRevealWhen: { flag: 'seen' } };
        expect(pinContextShown(held, 'temple', sc('left'))).toBe(false);
        expect(pinContextShown(held, 'temple', sc('all'))).toBe(true);
        expect(pinAsShown(held, 'temple', sc('left'))).not.toHaveProperty('context');
        expect(pinAsShown(held, 'temple', sc('left')).label).toBe('chest');
    });

    it("a pin rule can hold every chest's context back, and a found chest's is drawn", () => {
        const rules: PinRule[] = [
            { id: 'r', match: { ids: ['chest'] }, contextRevealWhen: { flag: 'seen' } },
        ];
        expect(pinContextShown(chest, 'temple', sc('left', { rules }))).toBe(false);
        const got = { ...chest, collectedBy: { flag: 'opened' } };
        expect(pinContextShown(got, 'temple', sc('found', { rules }))).toBe(true);
    });

    it('SPOILERS-13: revealing the pin reveals its context', () => {
        const held = { ...chest, contextRevealWhen: { flag: 'seen' } };
        expect(pinContextShown(held, 'temple', sc('left', { reveals: ['pin:temple/chest'] }))).toBe(
            true,
        );
    });
});

describe("SPOILERS-45: a pin's holds line", () => {
    const sealed = pin('chest', {
        collectedBy: { flag: 'shut' },
        context: 'Read 600 / 1000 A.D. as the two eras.',
        holds: 'Holds Tonic.',
    });
    it('is held back at every level below 3 until the pin is found, the context stays', () => {
        expect(pinHoldsShown(sealed, 'temple', sc('left'))).toBe(false);
        expect(pinHoldsShown(sealed, 'temple', sc('found'))).toBe(false);
        expect(pinHoldsShown(sealed, 'temple', sc('all'))).toBe(true);
        const shown = pinAsShown(sealed, 'temple', sc('left'));
        expect(shown).not.toHaveProperty('holds');
        expect(shown.context).toBe('Read 600 / 1000 A.D. as the two eras.');
        const got = { ...sealed, collectedBy: { flag: 'opened' } };
        expect(pinAsShown(got, 'temple', sc('found')).holds).toBe('Holds Tonic.');
    });

    it("its own reveal, a pin rule's reveal, or the player's Reveal shows it", () => {
        const own = { ...sealed, holdsRevealWhen: { flag: 'opened' } };
        expect(pinHoldsShown(own, 'temple', sc('left'))).toBe(true);
        const unmet = { ...sealed, holdsRevealWhen: { flag: 'seen' } };
        expect(pinHoldsShown(unmet, 'temple', sc('left'))).toBe(false);
        const rules: PinRule[] = [
            { id: 'r', match: { ids: ['chest'] }, holdsRevealWhen: { flag: 'opened' } },
        ];
        expect(pinHoldsShown(sealed, 'temple', sc('left', { rules }))).toBe(true);
        expect(pinHoldsShown(sealed, 'temple', sc('left', { reveals: ['pin:temple/chest'] }))).toBe(
            true,
        );
    });
});

describe('SPOILERS-39: a still-a-place category is not a find', () => {
    /* a door the game tracks, a shut one: its pack says it is a place, so nobody finds it */
    const shutDoor = pin('shut_door', { category: 'doors', collectedBy: { flag: 'shut' } });
    const lockedChest = pin('locked_chest', { collectedBy: { flag: 'shut' } });
    it.each<[string, MapLandmark, SpoilerLevel, string]>([
        ['a tracked door of the category, level 1', shutDoor, 'found', 'shown'],
        ['a tracked pin of no category, level 1', lockedChest, 'found', 'withheld'],
        [
            'a shut objective pin of the category is still a find, level 1',
            pin('shut_goal', { category: 'doors', requiresObjective: 'o1' }),
            'found',
            'withheld',
        ],
    ])('%s: %s', (_name, lm, level, expected) => {
        expect(view(lm, level)).toBe(expected);
    });

    it.each<SpoilerLevel>(['found', 'left', 'all'])(
        'an opened door leading to an area not visited reads as a plain done pin does, level %s',
        level => {
            const area = { area: 'cellar', collectedBy: { flag: 'opened' } };
            const openedDoor = pin('d', { category: 'doors', ...area });
            const plain = pin('d', { category: 'chests', ...area });
            expect(view(openedDoor, level)).toBe(view(plain, level));
        },
    );
});

describe('SPOILERS-12: what other places may name of a pin', () => {
    const boss = pin('boss', { revealWhen: { flag: 'seen' }, context: 'Holds the Bow' });

    it('a link names a pin drawn by name, without a context kept back, and never a "?" pin', () => {
        expect(pinAsNamed(door, 'temple', sc('left'), false)).toEqual(door);
        expect(pinAsNamed(boss, 'temple', sc('left'), false)).toBeUndefined();
        expect(pinAsNamed(boss, 'temple', sc('found'), false)).toBeUndefined();
        expect(pinAsNamed(boss, 'temple', sc('all'), false)).toEqual(boss);
        /* a pin the player routed to is theirs: named, its context still the level's */
        expect(pinAsNamed(boss, 'temple', sc('left'), true)).toEqual(
            pinAsShown(boss, 'temple', sc('left')),
        );
        expect(pinAsNamed(boss, 'temple', sc('left'), true)?.label).toBe('boss');
    });

    it('a route never goes through a "?" pin', () => {
        const drawn = [door, unseenPin(boss), opened];
        expect(pinsToRoute(drawn, new Set(['boss'])).map(lm => lm.id)).toEqual([
            'door',
            'opened_chest',
        ]);
    });
});

describe('MAP-172: a pin in a shut secret cell is kept back at every level but Everything', () => {
    const inB = pin('in_b', { kind: 'entry', cell: 'b' });
    const base = cellMap([inB], []).layers[0];
    if (!base) throw new Error('no layer');
    const layer = { ...base, secretWhen: { b: { flag: 'wallBroken' } } };
    const at = (level: SpoilerLevel, flags: Record<string, boolean> = {}) =>
        pinSpoilerView(
            inB,
            'temple',
            inLayer({ ...sc(level), state: state({ locationId: 'temple', flags }) }, layer),
        );

    it('is withheld at levels 1 and 2 while the wall stands, shown at Everything', () => {
        expect(at('found')).toBe('withheld');
        expect(at('left')).toBe('withheld');
        expect(at('all')).toBe('shown');
    });

    it('shows once the wall is broken', () => {
        expect(at('left', { wallBroken: true })).toBe('shown');
    });
});

describe('MAP-99: a pin in a cell the level leaves out is kept back with it', () => {
    const inB = pin('in_b', { kind: 'entry', cell: 'b' });
    const layer = cellMap([inB], ['b']).layers[0];
    if (!layer) throw new Error('no layer');
    const at = (level: SpoilerLevel, lm: MapLandmark = inB) =>
        pinSpoilerView(lm, 'temple', inLayer(sc(level), layer));

    it('is withheld at level 1 until the cell is explored, whatever its own reveal', () => {
        expect(at('found')).toBe('withheld');
        expect(pinSpoilerView(inB, 'temple', sc('found'))).toBe('shown');
        expect(at('left')).toBe('shown');
        expect(at('all')).toBe('shown');
    });

    it('is not named to a link either', () => {
        expect(pinAsNamed(inB, 'temple', inLayer(sc('found'), layer), false)).toBeUndefined();
    });

    it('#1197: a pin the game ticked goes with its room too, and is drawn the moment the room is', () => {
        const done = pin('in_b', { cell: 'b', collectedBy: { flag: 'opened' } });
        const ticked = state({ locationId: 'temple', flags: { opened: true, b: false } });
        expect(
            pinSpoilerView(done, 'temple', inLayer({ ...sc('found'), state: ticked }, layer)),
        ).toBe('withheld');
        expect(at('left', done)).toBe('shown');
        const entered = state({ locationId: 'temple', flags: { opened: true, b: true } });
        expect(
            pinSpoilerView(done, 'temple', inLayer({ ...sc('found'), state: entered }, layer)),
        ).toBe('shown');
    });

    it('#1197: with no state read, a ticked pin in an unread cell is still drawn (unknown is not "left out")', () => {
        const done = pin('in_b', { cell: 'zzz', collectedBy: { flag: 'opened' } });
        expect(at('found', done)).toBe('shown');
    });

    it('MAP-62: a door the game ticked is no find, so its room being left out takes it too', () => {
        const door = pin('in_b', { cell: 'b', category: 'doors', collectedBy: { flag: 'opened' } });
        const entered = state({ locationId: 'temple', flags: { opened: true, b: true } });
        /* level 1 leaves the room out: the opened door goes with it, not found like a chest */
        expect(at('found', door)).toBe('withheld');
        expect(at('left', door)).toBe('shown');
        expect(at('all', door)).toBe('shown');
        /* once the room is entered the door shows */
        const inRoom = inLayer({ ...sc('found'), state: entered }, layer);
        expect(pinSpoilerView(door, 'temple', inRoom)).toBe('shown');
        /* one the player ticked by hand is theirs, and found */
        const byHand = { ...sc('found'), manualDoneForGame: new Set(['temple:in_b']) };
        expect(pinSpoilerView(door, 'temple', inLayer(byHand, layer))).toBe('shown');
    });

    it('stays when the player ticked it by hand', () => {
        const ticked = { ...sc('found'), manualDoneForGame: new Set(['temple:in_b']) };
        expect(pinSpoilerView(inB, 'temple', inLayer(ticked, layer))).toBe('shown');
    });

    it('is drawn when its cell is not one the layer lists', () => {
        expect(at('found', pin('elsewhere', { kind: 'entry', cell: 'zzz' }))).toBe('shown');
    });

    it('is drawn, not withheld, when the cell reads masked ("Only what is left")', () => {
        /* the real cell view: an unexplored cell at level 2 is "masked", and only "withheld" holds a pin back */
        expect(inLayer(sc('left'), layer).cellView?.('b')).toBe('masked');
        expect(at('left')).toBe('shown');
        expect(pinSpoilerView(inB, 'temple', { ...sc('found'), cellView: () => 'masked' })).toBe(
            'shown',
        );
    });
});
