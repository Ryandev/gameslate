import type { PlacedActor } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { state } from '../testing/fixtures.js';

/* MAP-372, #647: a tapped live enemy or person is ringed (their card goes through spotCard, not the
 * landmark callback), the ring follows it as it moves, and goes when the card closes. */

const ringed = (c: HTMLElement) => c.querySelectorAll('button.map-landmark.is-open-pin');

const goblin = (id: string, x: number, z = 40): PlacedActor => ({
    id,
    label: 'Skulltula',
    x,
    y: 0,
    z,
});

function actorsMap(enemies: PlacedActor[], npcs: PlacedActor[] = []) {
    const mapProps = props({
        gameState: state({ position: null, enemies, npcs }),
        mapOptions: {
            ...props().mapOptions,
            showEnemies: true,
            showNpcs: true,
            groupPinsBelowZoom: 0,
        },
        getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
    });
    return { mapProps, r: render(<MapPanel {...mapProps} />) };
}
const actorButtons = (c: HTMLElement) => [
    ...c.querySelectorAll<HTMLElement>(
        'button.map-landmark.is-live-enemy, button.map-landmark.is-live-npc',
    ),
];

describe('MAP-372, #647: a tapped live enemy or person is ringed, and the ring follows it', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rings only the tapped one of two enemies of one name, and clears it on close', () => {
        const { r } = actorsMap([goblin('s1', 20), goblin('s2', 60)]);
        const [a, b] = actorButtons(r.container);
        r.click(b);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(ringed(r.container)).toHaveLength(1);
        expect(b?.classList.contains('is-open-pin')).toBe(true);
        expect(a?.classList.contains('is-open-pin')).toBe(false);
        r.click(
            r.container.querySelector<HTMLElement>('[aria-label="Close hint card"]') ?? undefined,
        );
        expect(actorButtons(r.container).some(x => x.classList.contains('is-open-pin'))).toBe(
            false,
        );
    });

    it('moves the ring with the enemy when it moves, and not to another', () => {
        const { mapProps, r } = actorsMap([goblin('s1', 20), goblin('s2', 60)]);
        r.click(actorButtons(r.container)[1]);
        const before = actorButtons(r.container)[1]?.style.left;
        r.rerender(
            <MapPanel
                {...mapProps}
                gameState={state({
                    position: null,
                    enemies: [goblin('s1', 20), goblin('s2', 85)],
                })}
            />,
        );
        const [a, b] = actorButtons(r.container);
        expect(b?.style.left).not.toBe(before);
        expect(b?.classList.contains('is-open-pin')).toBe(true);
        expect(a?.classList.contains('is-open-pin')).toBe(false);
    });

    it('rings a person whose card is open', () => {
        const { r } = actorsMap([], [{ id: 'n1', label: 'Guard', x: 30, y: 0, z: 30 }]);
        const [n] = actorButtons(r.container);
        r.click(n);
        expect(n?.classList.contains('is-open-pin')).toBe(true);
    });
});
