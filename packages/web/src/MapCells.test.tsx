import { describe, expect, it } from 'vitest';
import type { MapLayer, SpoilerLevel } from '@gameslate/sdk';
import { parseVectorFloorplan } from './floorplan.js';
import { BaseMap } from './MapLayers.js';
import { cellViewFor } from './mapCells.js';
import { render } from './testing/render.js';
import { state } from './testing/fixtures.js';

/* MAP-19, drawn: a cell not explored is an outline at level 2 and left out at level 1 */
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
});
