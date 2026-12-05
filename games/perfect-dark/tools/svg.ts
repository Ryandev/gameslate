/* Schematic SVG floorplan of one layer: the layer's rooms bright, the other layers ghosted. */
import { num, pyHtmlEscape, pyRound, pyStr } from '../../shared/tools/py.js';
import type { Cluster } from './clusters.js';
import type { Point, RoomOutline, Transform } from './geometry.js';

const WIDTH = 1000;
const HEIGHT = 950;
const GRID_START = 50;
const GRID_STEP = 75;

function gridLines(): string[] {
    const lines: string[] = [];
    for (let g = GRID_START; g < WIDTH; g += GRID_STEP) {
        lines.push(`    <line x1="${g}" y1="0" x2="${g}" y2="${HEIGHT}"/>`);
    }
    for (let g = GRID_START; g < HEIGHT; g += GRID_STEP) {
        lines.push(`    <line x1="0" y1="${g}" x2="${WIDTH}" y2="${g}"/>`);
    }
    return lines;
}

function polygons(rooms: number[], outlines: Map<number, RoomOutline>, t: Transform): string[] {
    const toUv = ([x, z]: Point): string =>
        `${pyStr(pyRound(t.scale.value * num(x) + t.tx.value, 1))},${pyStr(pyRound(t.scale.value * num(z) + t.ty.value, 1))}`;
    return rooms.flatMap(r =>
        (outlines.get(r)?.loops ?? []).map(
            loop => `    <polygon points="${loop.map(toUv).join(' ')}"/>`,
        ),
    );
}

export function renderLayerSvg(
    bg: string,
    cluster: Cluster,
    outlines: Map<number, RoomOutline>,
    t: Transform,
): string {
    const layerRooms = new Set(cluster.rooms);
    const ghosts = [...outlines.keys()].filter(r => !layerRooms.has(r)).sort((a, b) => a - b);
    const title = pyHtmlEscape(`${bg.toUpperCase()} // ${cluster.name.toUpperCase()}`);
    const subtitle = pyHtmlEscape('SCHEMATIC TACTICAL FLOORPLAN');
    const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">`,
        `  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="#090d16"/>`,
        '  <g stroke="#131c2e" stroke-width="1">',
        ...gridLines(),
        '  </g>',
        '  <g fill="#0e1624" stroke="#1c2a42" stroke-width="1" opacity="0.5">',
        ...polygons(ghosts, outlines, t),
        '  </g>',
        '  <g fill="#13263e" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round">',
        ...polygons(cluster.rooms, outlines, t),
        '  </g>',
        `  <text x="28" y="38" fill="#7dd3fc" font-family="monospace" font-size="16" font-weight="bold">${title}</text>`,
        `  <text x="28" y="58" fill="#64748b" font-family="monospace" font-size="12">${subtitle}</text>`,
        '</svg>\n',
    ];
    return lines.join('\n');
}
