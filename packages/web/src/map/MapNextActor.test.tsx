import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlacedActor, SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import type { MapPanelProps } from './map-types.js';
import { nextLiveActor } from './nextMark.js';

/* MAP-399: a person's or enemy's fixed pin is left out of the room a live one is drawn in (MAP-05);
 * the mark then goes to the live actor of that name nearest the pin, else the pin keeps it. */

const person = (id: string, label: string, x: number, z: number): PlacedActor => ({
    id,
    label,
    x,
    y: 0,
    z,
    roomId: 1,
});

function mapWith(
    npcs: PlacedActor[],
    over: Partial<MapPanelProps> = {},
    level: SpoilerLevel = 'all',
) {
    const gameState = state({
        position: null,
        locationId: 'forest',
        flags: { ready: false },
        npcs,
    });
    const landmarks = [
        pin('act_r1_mido', { label: 'Mido', kind: 'npc', world: [40, 0, 40] }),
        pin('act_r1_veiled', {
            label: 'Veiled Man',
            kind: 'npc',
            world: [20, 0, 20],
            revealWhen: { flag: 'ready' },
        }),
    ];
    return render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState,
                    mapConfig: oneLayerMap(landmarks),
                    mapOptions: { ...props().mapOptions, showNpcs: true, groupPinsBelowZoom: 0 },
                    getSpotHint: () => null,
                    nextPinId: 'act_r1_mido',
                    ...over,
                })}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
}

const buttons = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('button.map-landmark')];
const marked = (c: HTMLElement) => buttons(c).filter(b => b.classList.contains('is-next-pin'));
const fixed = (c: HTMLElement) => buttons(c).filter(b => !b.classList.contains('is-live-npc'));
const live = (c: HTMLElement) => buttons(c).filter(b => b.classList.contains('is-live-npc'));
const tagOf = (b: HTMLElement) => b.querySelector('.landmark-tag')?.textContent;

describe('MAP-399: the mark where a live person stands in the goal pin\u2019s room', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rings the live person of that name nearest the pin, and draws no fixed pin', () => {
        const r = mapWith([person('near', 'Mido', 45, 45), person('far', 'Mido', 90, 90)]);
        const [m, ...rest] = marked(r.container);
        expect(rest).toHaveLength(0);
        expect(m?.dataset.actorId).toBe('near');
        expect(tagOf(m!)).toBe('Next: Mido');
        expect(fixed(r.container)).toHaveLength(0);
    });

    it('rings the nearer one whichever is listed first', () => {
        const r = mapWith([person('far', 'Mido', 90, 90), person('near', 'Mido', 45, 45)]);
        expect(marked(r.container).map(b => b.dataset.actorId)).toEqual(['near']);
    });

    it('keeps the fixed pin, ringed, when that person is away (only someone else is there)', () => {
        const r = mapWith([person('saria', 'Saria', 45, 45)]);
        const [m, ...rest] = marked(r.container);
        expect(rest).toHaveLength(0);
        expect(m?.dataset.actorId).toBeUndefined();
        expect(tagOf(m!)).toBe('Next: Mido');
        expect(live(r.container).filter(b => b.classList.contains('is-next-pin'))).toHaveLength(0);
    });

    it('marks one pin, never both the person and the fixed pin', () => {
        const r = mapWith([person('near', 'Mido', 45, 45)]);
        expect(marked(r.container)).toHaveLength(1);
        expect(buttons(r.container).filter(b => tagOf(b)?.includes('Mido'))).toHaveLength(1);
    });

    it('marks nothing with the switch off', () => {
        const r = mapWith([person('near', 'Mido', 45, 45)], {
            mapOptions: { ...props().mapOptions, showNpcs: true, showNextMark: false },
        });
        expect(marked(r.container)).toHaveLength(0);
    });

    it('marks nothing where the pin is held back ("?" or left out): the pin\u2019s rule', () => {
        for (const level of ['left', 'found'] as const) {
            const r = mapWith(
                [person('v', 'Veiled Man', 22, 22)],
                { nextPinId: 'act_r1_veiled' },
                level,
            );
            expect(marked(r.container)).toHaveLength(0);
            expect(r.container.textContent).not.toContain('Next');
        }
    });

    it('names the actor for the pin: same name, any case, nearest by distance', () => {
        const pinAt = pin('p', { label: 'Mido', world: [0, 0, 0] });
        const a = person('a', 'MIDO', 10, 0);
        const b = person('b', 'Mido ', 3, 0);
        expect(nextLiveActor(pinAt, [a, b])?.id).toBe('b');
        expect(nextLiveActor(pinAt, [person('c', 'Saria', 1, 0)])).toBeUndefined();
    });
});
