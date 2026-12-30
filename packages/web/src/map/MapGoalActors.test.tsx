import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlacedActor, SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import type { MapPanelProps } from './map-types.js';

/* MAP-597: a pin that stands for Next's goal, not the step's own, passes the mark to the live one
 * of its name in its room, as the step's own pin does (MAP-399). */

const FREE = { locationId: 'camp', pinId: 'way_in' };

const person = (id: string, roomId: number, label = 'Prisoner', x = 10): PlacedActor => ({
    id,
    label,
    x,
    y: 0,
    z: 10,
    roomId,
});
const cell = (room: number, over: object = {}) =>
    pin(`act_r${room}_p`, {
        label: 'Prisoner',
        kind: 'npc',
        world: [10, 0, 10 * room],
        goal: { ...FREE, always: true },
        hiddenWhen: { flag: `freed_${room}` },
        ...over,
    });

function prison(
    npcs: PlacedActor[] | undefined,
    o: {
        flags?: Record<string, boolean>;
        level?: SpoilerLevel;
        next?: typeof FREE | null;
        pins?: ReturnType<typeof cell>[];
        enemies?: PlacedActor[];
        over?: Partial<MapPanelProps>;
    } = {},
) {
    const gameState = state({
        position: null,
        locationId: 'prison',
        flags: { ready: false, freed_1: false, freed_2: false, freed_3: false, ...o.flags },
        ...(npcs && { npcs }),
        ...(o.enemies && { enemies: o.enemies }),
    });
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState,
                    mapConfig: oneLayerMap(o.pins ?? [cell(1), cell(2), cell(3)]),
                    mapOptions: {
                        ...props().mapOptions,
                        showNpcs: true,
                        showEnemies: true,
                        groupPinsBelowZoom: 0,
                    },
                    getSpotHint: () => null,
                    ...o.over,
                })}
            />,
            scopeAt(o.level ?? 'all', {
                state: gameState,
                nextGoal: o.next === undefined ? FREE : o.next,
            }),
        ),
    );
    const buttons = [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')];
    const nameOf = (b: HTMLElement) => b.dataset.actorId ?? 'pin';
    return {
        drawn: buttons.map(nameOf),
        marked: buttons.filter(b => b.classList.contains('is-next-pin')).map(nameOf),
        tags: buttons.map(b => b.querySelector('.landmark-tag')?.textContent),
    };
}

describe('MAP-597: a goal pin\u2019s mark goes to the live one it is left out for', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rings the live one in place of the pin of its room; the other rooms\u2019 pins keep theirs', () => {
        const r = prison([person('one', 1)]);
        expect(r.marked).toEqual(['one', 'pin', 'pin']);
        expect(r.drawn).toEqual(r.marked);
        expect(r.tags[0]).toBe('Next: Prisoner');
    });

    it('comes back to the pin when the live list goes', () => {
        expect(prison(undefined).marked).toEqual(['pin', 'pin', 'pin']);
    });

    it('never rings one whose own pin the save has taken away, though the others\u2019 are left out', () => {
        const r = prison([person('freed', 1), person('two', 2), person('guard', 3, 'Guard')], {
            flags: { freed_1: true },
        });
        expect(r.marked).toEqual(['two', 'pin']);
        expect(r.drawn).toEqual(['freed', 'two', 'guard', 'pin']);
    });

    it('never rings a second of the same name in the room: one pin, one mark, the nearest', () => {
        const r = prison([person('far', 1, 'Prisoner', 90), person('near', 1)], {
            pins: [cell(1)],
        });
        expect(r.marked).toEqual(['near']);
    });

    it('two pins of one room share out two people, and with one there leave the other pin out', () => {
        const second = {
            ...cell(1),
            id: 'act_r1_q',
            world: [90, 0, 10] as [number, number, number],
        };
        const pins = [cell(1), second];
        const [a, b] = [person('a', 1), person('b', 1, 'Prisoner', 95)];
        expect(prison([a, b], { pins }).marked).toEqual(['a', 'b']);
        const alone = prison([b], { pins });
        expect([alone.drawn, alone.marked]).toEqual([['b'], ['b']]);
    });

    it('keeps the pin, ringed, where only others are in its room', () => {
        const r = prison([person('guard', 1, 'Guard')], { pins: [cell(1)] });
        expect([r.drawn, r.marked]).toEqual([['guard', 'pin'], ['pin']]);
    });

    it('marks nobody while Next is something else or nothing, or the switch is off', () => {
        const others = [null, { locationId: 'camp', pinId: 'other' }];
        for (const next of others) {
            const r = prison([person('one', 1)], { next, pins: [cell(1)] });
            expect([r.drawn, r.marked]).toEqual([['one'], []]);
        }
    });

    it('marks nobody where the level holds the pin back', () => {
        const pins = [cell(1, { revealWhen: { flag: 'ready' } })];
        for (const level of ['left', 'found'] as const) {
            const r = prison([person('one', 1)], { level, pins });
            expect(r.marked).toEqual([]);
            expect(r.tags.join()).not.toContain('Next');
        }
    });

    it('marks an enemy in the same way', () => {
        const pins = [cell(1, { kind: 'enemy', label: 'Turnkey' })];
        const r = prison([], { pins, enemies: [person('foe', 1, 'Turnkey')] });
        expect([r.drawn, r.marked]).toEqual([['foe'], ['foe']]);
    });

    it('leaves the step\u2019s own pin to its own rule: one person is never marked twice over', () => {
        const own = cell(1, { goal: undefined });
        const pins = [
            own,
            { ...cell(1), id: 'act_r1_q', world: [12, 0, 10] as [number, number, number] },
        ];
        const r = prison([person('one', 1)], { pins, over: { nextPinId: own.id } });
        expect([r.drawn, r.marked]).toEqual([['one'], ['one']]);
    });
});
