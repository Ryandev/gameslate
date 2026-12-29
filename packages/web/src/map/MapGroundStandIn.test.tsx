import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

const plan = {
    cellAreas: [],
    shapes: [
        {
            kind: 'rect',
            cell: 'hall',
            attrs: { x: '0', y: '0', width: '5', height: '5' },
            paint: { fill: 'red' },
        },
        {
            kind: 'rect',
            cell: 'tower',
            attrs: { x: '5', y: '5', width: '5', height: '5' },
            paint: { fill: 'red' },
        },
        { kind: 'line', attrs: { x1: '0', y1: '0', x2: '9', y2: '9' }, paint: { stroke: 'red' } },
    ],
} as never;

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

    it('MAP-568: with cells hidden the stand-in is the cut picture alone: no fog, shapes or lines drawn twice', () => {
        const cellView = (c?: string) =>
            c === 'hall' ? 'shown' : c === 'tower' ? 'masked' : 'shown';
        const { container } = render(
            <BaseMap {...base} kind="rendered-cells" plan={plan} cellView={cellView} />,
        );
        const stand = container.querySelector('.map-standin');
        expect(stand?.querySelectorAll('image')).toHaveLength(1);
        expect(stand?.querySelector('clipPath [data-cell="hall"]')).not.toBeNull();
        expect(stand?.querySelector('clipPath [data-cell="tower"]')).toBeNull();
        expect(stand?.querySelector('.map-unexplored, line, text, [data-cell="tower"]')).toBeNull();
        /* the real one still draws the fog and the shape naming no cell */
        const real = container.querySelector('.map-ground')?.firstElementChild;
        expect(real?.querySelector('.map-unexplored')).not.toBeNull();
        expect(real?.querySelector('line')).not.toBeNull();
    });

    it('MAP-564: the stand-in is painted all the time and shown by opacity, never display or visibility', () => {
        const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8');
        const rule = (sel: string) => {
            const at = css.indexOf(`${sel} {`);
            return css.slice(at, css.indexOf('}', at));
        };
        const standIn = rule('.map-standin');
        expect(standIn).toMatch(/opacity: 0\.0\d/);
        expect(standIn).not.toMatch(/display:|visibility:/);
        expect(rule('.map-viewport.is-zooming .map-standin')).toMatch(/opacity: 1/);
        expect(rule('.map-viewport.is-zooming .map-standin')).not.toMatch(/display:|visibility:/);
    });

    it('MAP-568: the wrapper is its own stacking context and the stand-in is not over the picture', () => {
        const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8');
        expect(css).toMatch(/\.map-ground \{[^}]*isolation: isolate/);
        expect(css).toMatch(/\.map-standin \{[^}]*z-index: 0/);
        expect(css).toMatch(/\.map-ground > :not\(\.map-standin\) \{[^}]*z-index: 1/);
    });

    it('MAP-564: a tilted Render picture has its stand-in turned the same way', () => {
        const tilted = { ...view, angles: { yawDeg: 30, pitchDeg: 40 } };
        const { container } = render(<BaseMap {...base} kind="rendered" tilted view={tilted} />);
        const turn = (sel: string) => container.querySelector<HTMLElement>(sel)?.style.transform;
        expect(turn('.map-ground > img')).toMatch(/rotate/);
        expect(turn('.map-standin > img')).toBe(turn('.map-ground > img'));
    });
});
