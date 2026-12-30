import { describe, expect, it } from 'vitest';
import { cellViewFor, type MapLayer, type SpoilerLevel } from '@mabelguide/sdk';
import { parseVectorFloorplan } from './map/floorplan.js';
import { BaseMap } from './map/MapLayers.js';
import { render } from './testing/render.js';
import { state } from './testing/fixtures.js';

/* MAP-19, drawn: a cell not explored is fog at level 2 and left out at level 1 */
describe('MAP-19: the base map draws only the cells the level allows', () => {
    const plan = parseVectorFloorplan(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
            '<g fill="#13263e"><path data-cell="hall" d="M0 0L1 0L1 1Z"/>' +
            '<path data-cell="tower" d="M5 5L6 5L6 6Z"/></g></svg>',
    );
    const layer = {
        id: 'castle',
        name: 'Castle',
        exploredWhen: {
            hall: { flag: 'hall' },
            tower: { flag: 'tower' },
        },
    } as unknown as MapLayer;
    const gameState = state({ flags: { hall: true, tower: false } });
    const drawn = (level: SpoilerLevel) => {
        const { container } = render(
            <BaseMap
                kind="vector"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl={null}
                rawSvgUrl="maps/castle.svg"
                plan={plan}
                cellView={cellViewFor(layer, gameState, level)}
                onCenterYLoaded={() => {}}
            />,
        );
        return [...container.querySelectorAll('path')].map(
            p =>
                `${p.getAttribute('data-cell')}${p.classList.contains('is-unexplored') ? ' (outline)' : ''}`,
        );
    };

    it.each<[SpoilerLevel, string[]]>([
        ['found', ['hall']],
        ['left', ['hall', 'tower (outline)']],
        ['all', ['hall', 'tower']],
    ])('at level %s', (level, cells) => {
        expect(drawn(level)).toEqual(cells);
    });

    /* the maintainer, 2026-12-17: "it wasnt clear the unseen areas": a room's lines in grey
     * read as a room, so a cell not explored is its shape in one flat fog, faded as a whole */
    it('draws a cell not explored at level 2 as a filled fog shape, in the one fog group', () => {
        const { container } = render(
            <BaseMap
                kind="vector"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl={null}
                rawSvgUrl="maps/castle.svg"
                plan={plan}
                cellView={cellViewFor(layer, gameState, 'left')}
                onCenterYLoaded={() => {}}
            />,
        );
        const fog = container.querySelectorAll('g.map-unexplored');
        expect(fog).toHaveLength(1);
        const tower = fog[0]?.querySelector<SVGElement>('[data-cell="tower"]');
        expect(tower?.style.fill).toBe('var(--plan-line-muted)');
        expect(tower?.style.stroke).toBe('none');
        expect(container.querySelector('g.map-unexplored [data-cell="hall"]')).toBeNull();
    });

    /* fill where the shape is filled (SVG fills one that names no fill), line where it has one */
    it.each<[string, string, { fill: string; stroke: string }]>([
        [
            'a line',
            'fill="none" stroke="#ffffff"',
            { fill: 'none', stroke: 'var(--plan-line-muted)' },
        ],
        ['a shape naming no fill', '', { fill: 'var(--plan-line-muted)', stroke: 'none' }],
        [
            'a filled shape with a line',
            'fill="#13263e" stroke="#ffffff"',
            { fill: 'var(--plan-line-muted)', stroke: 'var(--plan-line-muted)' },
        ],
    ])('draws %s not explored in the fog as the plan drew it', (_, paint, fogged) => {
        const own = parseVectorFloorplan(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path data-cell="tower" ${paint} d="M5 5L6 5L6 6Z"/></svg>`,
        );
        const { container } = render(
            <BaseMap
                kind="vector"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl={null}
                rawSvgUrl="maps/castle.svg"
                plan={own}
                cellView={cellViewFor(layer, gameState, 'left')}
                onCenterYLoaded={() => {}}
            />,
        );
        const tower = container.querySelector<SVGElement>('g.map-unexplored [data-cell="tower"]');
        expect({ fill: tower?.style.fill, stroke: tower?.style.stroke }).toEqual(fogged);
    });
});

/* MAP-27: the rendered picture, cut to the cells the level draws whole */
describe('MAP-27: a rendered picture shows only the cells the level allows', () => {
    const plan = parseVectorFloorplan(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
            '<g fill="#13263e"><path data-cell="hall" d="M0 0L1 0L1 1Z"/>' +
            '<path data-cell="tower" d="M5 5L6 5L6 6Z"/></g>' +
            '<path data-cell="hall" stroke="#ffffff" fill="none" d="M0 0L2 0"/></svg>',
    );
    const layer = {
        id: 'castle',
        name: 'Castle',
        exploredWhen: { hall: { flag: 'hall' }, tower: { flag: 'tower' } },
    } as unknown as MapLayer;
    const gameState = state({ flags: { hall: true, tower: false } });
    const drawn = (level: SpoilerLevel) => {
        const { container } = render(
            <BaseMap
                kind="rendered-cells"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl="/local-assets/game/maps/castle.webp"
                rawSvgUrl="maps/castle.svg"
                plan={plan}
                cellView={cellViewFor(layer, gameState, level)}
                onCenterYLoaded={() => {}}
            />,
        );
        /* the picture and, under it while a zoom is under way, its stand-in (MAP-567) */
        const part = (root: Element | null | undefined) => {
            const clip = root?.querySelector('clipPath');
            const image = root?.querySelector('image');
            return {
                cut: [...(clip?.querySelectorAll('[data-cell]') ?? [])].map(e =>
                    e.getAttribute('data-cell'),
                ),
                /* the fog MAP-19 draws, in its one group */
                outlines: [
                    ...(root?.querySelectorAll<SVGElement>('g.map-unexplored [data-cell]') ?? []),
                ].map(e => `${e.getAttribute('data-cell') ?? ''} ${e.style.fill}`),
                clipped:
                    image?.getAttribute('clip-path') === `url(#${clip?.getAttribute('id') ?? ''})`,
                href: image?.getAttribute('href'),
            };
        };
        const ground = container.querySelector('.map-ground');
        const real = part(ground?.firstElementChild);
        /* the stand-in is the cut picture alone: the same cuts and clip, no fog of its own */
        const { outlines: _fog, ...cutOnly } = real;
        const stand = part(ground?.querySelector('.map-standin > svg'));
        expect(stand, 'MAP-567').toEqual({ ...cutOnly, outlines: [] });
        return real;
    };

    it.each<[SpoilerLevel, string[], string[]]>([
        ['found', ['hall', 'hall'], []],
        ['left', ['hall', 'hall'], ['tower var(--plan-line-muted)']],
        ['all', ['hall', 'tower', 'hall'], []],
    ])(
        'MAP-567: at level %s the stand-in shows the same cells as the picture',
        (level, cut, outlines) => {
            const d = drawn(level);
            expect(d.cut).toEqual(cut);
            expect(d.outlines).toEqual(outlines);
            expect(d.clipped).toBe(true);
            expect(d.href).toBe('/local-assets/game/maps/castle.webp');
        },
    );

    it('draws a shape naming no cell as the plan does, and cuts no picture to it', () => {
        const backdrop = parseVectorFloorplan(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
                '<rect class="backdrop" x="0" y="0" width="10" height="10" fill="#000000"/>' +
                '<path data-cell="hall" fill="#13263e" d="M0 0L1 0L1 1Z"/></svg>',
        );
        const { container } = render(
            <BaseMap
                kind="rendered-cells"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl="/local-assets/game/maps/castle.webp"
                rawSvgUrl="maps/castle.svg"
                plan={backdrop}
                cellView={cellViewFor(layer, gameState, 'found')}
                onCenterYLoaded={() => {}}
            />,
        );
        const real = container.querySelector('.map-ground')?.firstElementChild;
        const clip = real?.querySelector('clipPath');
        expect(clip?.children.length).toBe(1);
        expect(clip?.querySelector('rect')).toBeNull();
        expect(real?.querySelectorAll(':scope > rect')).toHaveLength(1);
    });

    it('draws nothing, not the raw drawing of every cell, before the plan has loaded', () => {
        const { container } = render(
            <BaseMap
                kind="rendered-cells"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl="/local-assets/game/maps/castle.webp"
                rawSvgUrl="maps/castle.svg"
                plan={null}
                cellView={cellViewFor(layer, gameState, 'found')}
                onCenterYLoaded={() => {}}
            />,
        );
        expect(container.querySelector('img')).toBeNull();
        expect(container.innerHTML).toBe('');
    });
});

/* MAP-590: a picture of another shape than the outline says where each cell of it is */
describe('MAP-590: a picture is cut to the area its drawing gives a cell', () => {
    const plan = parseVectorFloorplan(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
            '<g fill="#13263e"><path data-cell="hall" d="M0 0L1 0L1 1Z"/>' +
            '<path data-cell="tower" d="M5 5L6 5L6 6Z"/><path data-cell="well" d="M8 8L9 8L9 9Z"/></g>' +
            '<g data-cell-areas="" fill="none" stroke="none">' +
            '<path data-cell="hall" d="M0 0L2 0L2 2Z"/><path data-cell="tower" d="M5 5L7 5L7 7Z"/>' +
            '<path data-cell="nook" d="M3 3L4 3L4 4Z"/><path data-cell="n1_1" d="M5 5L9 5L9 9Z"/></g></svg>',
    );
    const layer = {
        id: 'castle',
        name: 'Castle',
        exploredWhen: { hall: { flag: 'hall' }, tower: { flag: 'tower' }, well: { flag: 'well' } },
        secretWhen: { nook: { flag: 'nook' } },
    } as unknown as MapLayer;
    const drawn = (flags: Record<string, boolean>, level: SpoilerLevel = 'left') => {
        const { container } = render(
            <BaseMap
                kind="rendered-cells"
                view={{ layer, vbW: 10, vbH: 10, angles: { yawDeg: 0, pitchDeg: 90 } }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl="/local-assets/game/maps/castle.webp"
                rawSvgUrl="maps/castle.svg"
                plan={plan}
                cellView={cellViewFor(layer, state({ flags }), level)}
                onCenterYLoaded={() => {}}
            />,
        );
        const real = container.querySelector('.map-ground > svg');
        const at = (within: string) =>
            [...(real?.querySelectorAll<SVGElement>(`${within} [data-cell]`) ?? [])].map(
                e => `${e.getAttribute('data-cell') ?? ''} ${e.getAttribute('d') ?? ''}`,
            );
        const fog = real?.querySelector<SVGElement>('g.map-unexplored [data-cell="tower"]');
        return { cut: at('clipPath'), fog: at('g.map-unexplored'), ink: fog?.style.fill };
    };

    it('MAP-590: the picture and the fog take the area, not what the plan draws', () => {
        const d = drawn({ hall: true, tower: false, well: true, nook: false });
        expect(d.cut).toEqual(['well M8 8L9 8L9 9Z', 'hall M0 0L2 0L2 2Z']);
        expect(d.fog).toEqual(['tower M5 5L7 5L7 7Z']);
        expect(d.ink).toBe('var(--plan-line-muted)');
        const found = drawn({ hall: true, tower: false, well: false, nook: false }, 'found');
        expect(found).toMatchObject({ cut: ['hall M0 0L2 0L2 2Z'], fog: [] });
    });

    it('MAP-590: a secret with an area and no shape is nothing until it opens, then its picture', () => {
        const shut = drawn({ hall: true, tower: true, well: true, nook: false });
        expect([...shut.cut, ...shut.fog].join()).not.toContain('nook');
        const open = drawn({ hall: true, tower: true, well: true, nook: true });
        expect(open.cut).toContain('nook M3 3L4 3L4 4Z');
    });

    it('MAP-590: an area of a cell the layer says nothing of (a list’s, MAP-29) uncovers no picture', () => {
        const d = drawn({ hall: true, tower: false, well: false, nook: false });
        expect([...d.cut, ...d.fog].join()).not.toContain('n1_1');
    });
});
