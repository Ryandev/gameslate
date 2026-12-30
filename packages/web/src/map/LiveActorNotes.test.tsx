import { guardNotNull, type MapLandmark, type PlacedActor } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { LiveActorPin } from './MapPins.js';

/* MAP-457: a live enemy's or NPC's own entry in the actor notes reaches its card: the pin's tap
 * opens a landmark that carries it. */

const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const view = { layer: first, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } };
const live = (over: Partial<PlacedActor> = {}): PlacedActor => ({
    id: 'e1',
    label: 'Axe Knight',
    x: 10,
    y: 0,
    z: 10,
    ...over,
});

function tap(kind: 'enemy' | 'npc', actor: PlacedActor): MapLandmark | undefined {
    const onOpen = vi.fn<(lm: MapLandmark) => void>();
    const r = render(
        <LiveActorPin actor={actor} kind={kind} view={view} tokenUrl={null} onOpen={onOpen} />,
    );
    r.click(r.container.querySelector<HTMLElement>('[data-actor-id]') ?? undefined);
    return onOpen.mock.calls[0]?.[0];
}

describe('LiveActorPin forwards the entry it names', () => {
    it.each(['enemy', 'npc'] as const)(
        'MAP-457: a %s’s tap opens a landmark that names it',
        kind => {
            expect(tap(kind, live({ notes: 'axe_knight_2' }))?.notes).toBe('axe_knight_2');
        },
    );

    it('MAP-457: one that names none opens a landmark with no notes at all', () => {
        const lm = tap('enemy', live());
        expect(lm).toBeDefined();
        expect(lm && 'notes' in lm).toBe(false);
    });
});
