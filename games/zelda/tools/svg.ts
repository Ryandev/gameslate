import { num, pyHtmlEscape, pyStr } from '../../shared/tools/py.js';
import { toUv, VIEW_H, VIEW_W } from './affine.js';
import type { Affine } from './affine.js';
import type { Loop } from './inputs.js';

/* The schematic floorplan for one layer: grid, water, ghosted other floors, this floor's rooms. */

const GRID_START = 50;
const GRID_STEP = 75;

export interface LayerSvgInput {
    affine: Affine;
    title: string;
    waterLoops: readonly Loop[];
    ghostLoops: readonly Loop[];
    roomLoops: readonly Loop[];
}

function polygon(affine: Affine, loop: Loop): string {
    const points = loop
        .map(([x, z]) => {
            const [u, v] = toUv(affine, num(x), num(z));
            return `${pyStr(u)},${pyStr(v)}`;
        })
        .join(' ');
    return `    <polygon points="${points}"/>`;
}

function gridLines(): string[] {
    const lines = ['  <g stroke="#131c2e" stroke-width="1">'];
    for (let g = GRID_START; g < VIEW_W; g += GRID_STEP) {
        lines.push(`    <line x1="${g}" y1="0" x2="${g}" y2="${VIEW_H}"/>`);
    }
    for (let g = GRID_START; g < VIEW_H; g += GRID_STEP) {
        lines.push(`    <line x1="0" y1="${g}" x2="${VIEW_W}" y2="${g}"/>`);
    }
    lines.push('  </g>');
    return lines;
}

const group = (open: string, affine: Affine, loops: readonly Loop[]): string[] => [
    open,
    ...loops.map(loop => polygon(affine, loop)),
    '  </g>',
];

export function renderLayerSvg({
    affine,
    title,
    waterLoops,
    ghostLoops,
    roomLoops,
}: LayerSvgInput): string {
    const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="${VIEW_W}" height="${VIEW_H}">`,
        `  <rect x="0" y="0" width="${VIEW_W}" height="${VIEW_H}" fill="#090d16"/>`,
        ...gridLines(),
    ];
    if (waterLoops.length) {
        lines.push(
            ...group(
                '  <g fill="#0a192f" stroke="#1e3a5f" stroke-width="1" opacity="0.55">',
                affine,
                waterLoops,
            ),
        );
    }
    lines.push(
        ...group(
            '  <g fill="#0e1624" stroke="#1c2a42" stroke-width="1" opacity="0.5">',
            affine,
            ghostLoops,
        ),
        ...group(
            '  <g fill="#13263e" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round">',
            affine,
            roomLoops,
        ),
        `  <text x="28" y="38" fill="#7dd3fc" font-family="monospace" font-size="16" font-weight="bold">${pyHtmlEscape(title)}</text>`,
        `  <text x="28" y="58" fill="#64748b" font-family="monospace" font-size="12">${pyHtmlEscape('SCHEMATIC ARCHITECTURAL FLOORPLAN')}</text>`,
        '</svg>\n',
    );
    return lines.join('\n');
}
