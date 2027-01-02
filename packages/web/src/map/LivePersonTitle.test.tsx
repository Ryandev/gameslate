import type { PlacedActor } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { state } from '../testing/fixtures.js';

/* MAP-652: the word "NPC" is not said to a player: a live person's hover shows its own name alone,
 * "Someone" with none, and a live enemy keeps its own hover. */

const actor = (id: string, label: string): PlacedActor => ({ id, label, x: 10, y: 0, z: 40 });

function titlesOf(npcs: PlacedActor[], enemies: PlacedActor[] = []) {
    const mapProps = props({
        gameState: state({ position: null, enemies, npcs }),
        mapOptions: {
            ...props().mapOptions,
            showEnemies: true,
            showNpcs: true,
            groupPinsBelowZoom: 0,
        },
    });
    const { container } = render(<MapPanel {...mapProps} />);
    return [
        ...container.querySelectorAll<HTMLElement>(
            'button.map-landmark.is-live-npc, button.map-landmark.is-live-enemy',
        ),
    ].map(button => button.title);
}

describe('MAP-652: a live person is not called an NPC on the Map', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows the name alone, and Someone with none', () => {
        expect(titlesOf([actor('p1', 'Pikmin part'), actor('p2', '')])).toEqual([
            'Pikmin part',
            'Someone',
        ]);
    });

    it('leaves a live enemy with its own hover', () => {
        expect(titlesOf([], [actor('e1', 'Skulltula')])).toEqual(['Skulltula (Live)']);
    });
});
