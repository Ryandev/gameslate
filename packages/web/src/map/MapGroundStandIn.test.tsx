import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { BaseMap } from './MapLayers.js';

const layer = { id: 'l', name: 'Termina Field' } as never;
const view = { layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } };
const base = {
    view,
    gameId: 'game',
    assetRev: '',
    imageExt: 'webp' as const,
    tilted: false,
    renderedUrl: '/local-assets/game/maps/field.webp',
    rawSvgUrl: 'maps/field.svg',
    plan: null,
    cellView: () => 'shown' as const,
    onCenterYLoaded: () => undefined,
};

describe('the ground has a stand-in beneath it (MAP-564 to MAP-569)', () => {
    it('MAP-564, MAP-569: a Render picture has the same picture beneath, one address, so one fetch and one decoded bitmap', () => {
        const { container } = render(<BaseMap {...base} kind="rendered" />);
        const real = container.querySelector('.map-ground > img');
        const stand = container.querySelector('.map-ground > .map-standin > img');
        expect(real?.getAttribute('src')).toBe(base.renderedUrl);
        expect(stand?.getAttribute('src')).toBe(base.renderedUrl);
        /* the real one is the one a screen reader and the floor's readiness look at */
        expect(real?.getAttribute('alt')).toBe('Termina Field');
        expect(stand?.getAttribute('alt')).toBe('');
        expect(container.querySelector('.map-standin')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('MAP-568: the stand-in holds the ground and nothing else: no lines, pins or names in it', () => {
        const { container } = render(<BaseMap {...base} kind="rendered" />);
        expect(container.querySelector('.map-standin')?.children).toHaveLength(1);
        expect(
            container.querySelector('.map-standin :is(svg, .landmark-token, .player-pin, text)'),
        ).toBeNull();
    });

    it('MAP-564: a tilted Render picture has its stand-in turned the same way', () => {
        const tilted = { ...view, angles: { yawDeg: 30, pitchDeg: 40 } };
        const { container } = render(<BaseMap {...base} kind="rendered" tilted view={tilted} />);
        const turn = (sel: string) => container.querySelector<HTMLElement>(sel)?.style.transform;
        expect(turn('.map-ground > img')).toMatch(/rotate/);
        expect(turn('.map-standin > img')).toBe(turn('.map-ground > img'));
    });
});
