import { describe, expect, it } from 'vitest';
import type { CellView, MapLayer } from '@mabelguide/sdk';
import { parseVectorFloorplan, type ParsedVectorFloorplan } from './floorplan.js';
import {
    HYBRID_EDGE_PX,
    HYBRID_LINE_MAX_PX,
    HYBRID_LINE_PX,
    HybridLines,
    hybridLines,
    linesOverKind,
} from './MapHybridLines.js';
import { hybridLinesOn } from './map-mode.js';
import { BaseMap } from './MapLayers.js';
import { floorplanToSvg } from '@mabelguide/sdk';
import { VectorShapeEl } from './MapVectorShapes.js';
import { render } from '../testing/render.js';

/* a plan as the sdk writes it: two rooms filled, each with a wall, a door and a step line; one line untagged */
const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e" stroke="none"><path data-cell="open" d="M0 0L40 0L40 40L0 40Z"/>' +
    '<path data-cell="secret" d="M50 0L90 0L90 40L50 40Z"/></g>' +
    '<g fill="none" stroke="#38bdf8">' +
    '<path data-cell="open" d="M0 0L40 0"/><path data-cell="secret" d="M50 0L90 0"/></g>' +
    '<path data-cell="open" stroke="#7dd3fc" fill="none" d="M10 40L20 40"/>' +
    '<path data-cell="secret" stroke="#7dd3fc" fill="none" d="M60 40L70 40"/>' +
    '<path stroke="#64748b" fill="none" d="M0 90L100 90"/></svg>';

const plan = (): ParsedVectorFloorplan => {
    const p = parseVectorFloorplan(SVG);
    if (!p) throw new Error('test drawing did not parse');
    return p;
};
const view = { layer: { id: 'f', name: 'F' } as unknown as MapLayer, vbW: 100, vbH: 100 };
const FLAT = { ...view, angles: { yawDeg: 0, pitchDeg: 90 } };

function base(props: { kind: 'rendered' | 'vector'; hybrid?: boolean; cellView?: CellView }) {
    return render(
        <BaseMap
            kind={props.kind}
            view={FLAT}
            gameId="game"
            assetRev=""
            imageExt="webp"
            tilted={false}
            renderedUrl="maps/f.webp"
            rawSvgUrl="maps/f.svg"
            plan={plan()}
            cellView={props.cellView ?? (() => 'shown')}
            hybridLines={props.hybrid}
            onCenterYLoaded={() => {}}
        />,
    );
}
const hybridPaths = (c: HTMLElement) => [
    ...c.querySelectorAll('.map-hybrid-line [stroke-width], .map-hybrid-line path'),
];

describe('MAP-213: Hybrid draws the Outline’s lines over the picture', () => {
    it('MAP-213: the stroked shapes, as lines only: no fill of the plan is drawn', () => {
        const lines = hybridLines(plan(), () => 'shown');
        expect(lines.map(s => s.attrs.d)).toEqual([
            'M0 0L40 0',
            'M50 0L90 0',
            'M10 40L20 40',
            'M60 40L70 40',
            'M0 90L100 90',
        ]);
        const { container } = base({ kind: 'rendered', hybrid: true });
        expect(container.querySelector('img.map-rendered-3d')).not.toBeNull();
        const drawn = [...container.querySelectorAll('.map-hybrid-lines path')] as SVGElement[];
        expect(drawn).toHaveLength(10);
        expect(drawn.every(p => p.style.fill === 'none')).toBe(true);
    });

    it('MAP-241: a line keeps its own strength: its opacity, and its width relative to the plan’s usual', () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
            '<path stroke="#38bdf8" fill="none" opacity="0.5" d="M10 10L40 10"/>' +
            '<path stroke="#38bdf8" fill="none" stroke-width="2.4" d="M10 20L40 20"/></svg>';
        const p = parseVectorFloorplan(svg);
        if (!p) throw new Error('test drawing did not parse');
        const { container } = render(
            <HybridLines plan={p} cellView={() => 'shown'} vbW={100} vbH={100} />,
        );
        const line = (d: string) =>
            container.querySelector(`.map-hybrid-line path[d="${d}"]`) as SVGElement;
        expect(line('M10 10L40 10').getAttribute('opacity')).toBe('0.7');
        expect(line('M10 20L40 20').getAttribute('opacity')).toBeNull();
        /* a plan's heavy backing line is no bolder than the Outline's wall (MAP-242) */
        expect(Number(line('M10 20L40 20').getAttribute('stroke-width'))).toBe(HYBRID_LINE_MAX_PX);
        expect(line('M10 10L40 10').getAttribute('stroke-width')).toBe(String(HYBRID_LINE_PX));
        /* its edge is still the wider */
        expect(
            Number(
                container
                    .querySelector('.map-hybrid-edge path[d="M10 20L40 20"]')
                    ?.getAttribute('stroke-width'),
            ),
        ).toBeGreaterThan(Number(line('M10 20L40 20').getAttribute('stroke-width')));
    });

    it('MAP-242: a line honours the plan’s stroke-opacity (Xenogears asks 0.6, Doom’s steps 0.35), its edge too', () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
            '<g stroke="#38bdf8" fill="none" stroke-opacity="0.35"><path d="M10 10L40 10"/></g>' +
            '<path stroke="#38bdf8" fill="none" stroke-opacity="0.6" d="M10 20L40 20"/>' +
            '<path stroke="#38bdf8" fill="none" d="M10 30L40 30"/></svg>';
        const p = parseVectorFloorplan(svg);
        if (!p) throw new Error('test drawing did not parse');
        const { container } = render(
            <HybridLines plan={p} cellView={() => 'shown'} vbW={100} vbH={100} />,
        );
        for (const group of ['map-hybrid-line', 'map-hybrid-edge']) {
            const of = (d: string) =>
                container.querySelector(`.${group} path[d="${d}"]`)?.getAttribute('stroke-opacity');
            expect(of('M10 10L40 10'), group).toBe('0.35');
            expect(of('M10 20L40 20'), group).toBe('0.6');
            expect(of('M10 30L40 30'), group).toBeNull();
        }
    });

    it('MAP-242: other floors’ faint lines, as a plugin writes them, are as faint in Hybrid as in the Outline', () => {
        /* a drawing as the sdk writes it: this floor's walls, and another floor's at 0.3 */
        const svg = floorplanToSvg({
            width: 100,
            height: 100,
            layers: [
                { stroke: '#38bdf8', strokeOpacity: 0.3, paths: ['M10 10L40 10'] },
                { stroke: '#38bdf8', paths: ['M10 20L40 20'] },
            ],
        });
        const p = parseVectorFloorplan(svg);
        if (!p) throw new Error('test drawing did not parse');
        const outline = render(
            <svg>
                {p.shapes.map((s, i) => (
                    <VectorShapeEl key={i} shape={s} unexplored={false} />
                ))}
            </svg>,
        ).container;
        const hybrid = render(
            <HybridLines plan={p} cellView={() => 'shown'} vbW={100} vbH={100} />,
        ).container;
        const faint = (c: HTMLElement, group: string, d: string) =>
            c.querySelector(`${group} path[d="${d}"]`)?.getAttribute('stroke-opacity');
        expect(faint(outline, 'svg', 'M10 10L40 10')).toBe('0.3');
        for (const group of ['.map-hybrid-line', '.map-hybrid-edge']) {
            expect(faint(hybrid, group, 'M10 10L40 10'), group).toBe('0.3');
            expect(faint(hybrid, group, 'M10 20L40 20'), group).toBeNull();
        }
    });

    it('MAP-241: a wall drawn twice (faint with no role, bright under walls) keeps both strengths', () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
            '<path stroke="#e5e7eb" fill="none" stroke-opacity="0.35" d="M10 10L40 10"/>' +
            '<g data-walls=""><path stroke="#e5e7eb" fill="none" d="M10 10L40 10M50 50L60 50"/></g></svg>';
        const p = parseVectorFloorplan(svg);
        if (!p) throw new Error('test drawing did not parse');
        const { container } = render(
            <HybridLines plan={p} cellView={() => 'shown'} vbW={100} vbH={100} />,
        );
        for (const group of ['map-hybrid-line', 'map-hybrid-edge']) {
            const ops = [...container.querySelectorAll(`.${group} path`)].map(e =>
                e.getAttribute('stroke-opacity'),
            );
            expect(ops, group).toEqual(['0.35', null]);
        }
    });

    it('MAP-217: with no picture to go over, Hybrid draws the lines alone: no fill, no height shading, no raw drawing', () => {
        const { container } = base({ kind: 'vector', hybrid: true });
        expect(container.querySelectorAll('.map-hybrid-lines')).toHaveLength(1);
        expect(container.querySelector('.map-vector-svg:not(.map-hybrid-lines)')).toBeNull();
        expect(container.querySelector('canvas, img')).toBeNull();
        const fills = [...container.querySelectorAll('path')].map(
            p => (p as SVGElement).style.fill,
        );
        expect(new Set(fills)).toEqual(new Set(['none']));
    });

    it('MAP-213: no line in Render or Outline', () => {
        expect(base({ kind: 'rendered' }).container.querySelector('.map-hybrid-lines')).toBeNull();
        expect(base({ kind: 'vector' }).container.querySelector('.map-hybrid-lines')).toBeNull();
    });

    it('MAP-213: a steady width on screen at any zoom, and a dark edge under each light line', () => {
        const { container } = base({ kind: 'rendered', hybrid: true });
        const widths = (g: string) =>
            [...container.querySelectorAll(`.${g} path`)].map(p => ({
                w: p.getAttribute('stroke-width'),
                fixed: p.getAttribute('vector-effect'),
            }));
        expect(new Set(widths('map-hybrid-line').map(x => x.w))).toEqual(
            new Set([String(HYBRID_LINE_PX)]),
        );
        expect(new Set(widths('map-hybrid-edge').map(x => x.w))).toEqual(
            new Set([String(HYBRID_EDGE_PX)]),
        );
        expect(HYBRID_EDGE_PX).toBeGreaterThan(HYBRID_LINE_PX);
        for (const x of [...widths('map-hybrid-line'), ...widths('map-hybrid-edge')])
            expect(x.fixed).toBe('non-scaling-stroke');
        /* the edge group comes first, so it lies under every line */
        const groups = [...container.querySelectorAll('.map-hybrid-lines > g')].map(g =>
            g.getAttribute('class'),
        );
        expect(groups).toEqual(['map-hybrid-edge', 'map-hybrid-line']);
    });

    it.each(['masked', 'withheld'] as const)(
        'MAP-214: never a line of a cell the Outline keeps back (%s)',
        keptBack => {
            const cellView: CellView = cell => (cell === 'secret' ? keptBack : 'shown');
            /* what the Outline draws of the plan: the shapes of the cells it shows whole */
            const outline = plan()
                .shapes.filter(s => cellView(s.cell) === 'shown' && s.paint.stroke !== undefined)
                .map(s => s.attrs.d);
            const hybrid = hybridLines(plan(), cellView).map(s => s.attrs.d);
            expect(hybrid).toEqual(outline);
            expect(hybrid).not.toContain('M50 0L90 0');
            expect(hybrid).not.toContain('M60 40L70 40');
            const { container } = base({ kind: 'rendered', hybrid: true, cellView });
            expect(hybridPaths(container).length).toBeGreaterThan(0);
            expect(
                [...container.querySelectorAll('.map-hybrid-lines path')].map(p =>
                    p.getAttribute('d'),
                ),
            ).not.toContain('M50 0L90 0');
        },
    );

    it('MAP-215: over a render, a cut render or a flat mesh, never over the plain plan or raw drawing', () => {
        expect(
            ['rendered', 'rendered-cells', 'mesh', 'vector', 'raw', 'none'].filter(k =>
                linesOverKind(k as never),
            ),
        ).toEqual(['rendered', 'rendered-cells', 'mesh']);
    });

    it('MAP-215: left out when tilted or turned, where the lines could not follow the floor', () => {
        expect(hybridLinesOn('hybrid', false)).toBe(true);
        expect(hybridLinesOn('hybrid', true)).toBe(false);
        expect(hybridLinesOn('render', false)).toBe(false);
        expect(hybridLinesOn('outline', false)).toBe(false);
    });
});
