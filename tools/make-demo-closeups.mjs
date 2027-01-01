/*
 * The demo's close pictures (docs/specs/map.md, MAP-620): the made-up rooms of Woodfall Temple's
 * "Close Rooms" floor each have two pictures of their own, and the floor a flat Render picture, all
 * drawn here from nothing (colours, a border, a big digit and bars for the size): no game art, no
 * file read (.claude/rules/data-licensing.md). Nothing is committed: `tools/demo-session.mjs`
 * writes them into the demo's local assets, at the sizes the manifest's `closeUp` names, so the
 * pictures can never drift from the layer. The ids the build lists are in assets-manifest.json;
 * one room's pictures are left out of it on purpose (the room `hall_unbuilt`: never asked for).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './make-demo-render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO_CLOSEUP_GAME_DIR = path.join(ROOT, 'tools/fixtures/zelda-demo/2ship2harkinian');
export const DEMO_CLOSEUP_LAYER = 'woodfall_temple-demo-closeup';

/* a room's digit and colour, by its cell id (the cells of maps/woodfall_temple-rooms.svg) */
const ROOMS = {
    hall_nw: { digit: 1, colour: [200, 90, 90] },
    hall_ne: { digit: 2, colour: [90, 200, 110] },
    hall_sw: { digit: 3, colour: [90, 130, 220] },
    hall_se: { digit: 4, colour: [220, 190, 80] },
    hall_mid: { digit: 5, colour: [190, 100, 210] },
    hall_held: { digit: 6, colour: [90, 210, 210] },
    hall_unbuilt: { digit: 7, colour: [230, 140, 70] },
};
const DIGITS = {
    1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
    7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
};
const WHITE = [245, 245, 245];

const raster = (width, height, paint) => {
    const rows = [];
    for (let y = 0; y < height; y++) {
        const row = Buffer.alloc(1 + width * 3);
        for (let x = 0; x < width; x++) row.set(paint(x, y), 1 + x * 3);
        rows.push(row);
    }
    return encodePng(width, height, rows);
};

/** A room's close picture: its colour, a white border, its digit big in the middle, and one bar
 * on the top edge for each size step (`step` 1 is the smallest), so two sizes differ to the eye. */
function closePicture(cell, step, width, height) {
    const { digit, colour } = ROOMS[cell];
    const glyph = DIGITS[digit];
    const unit = Math.floor(Math.min(width, height) / 12);
    const left = Math.floor((width - 5 * unit) / 2);
    const top = Math.floor((height - 7 * unit) / 2);
    return raster(width, height, (x, y) => {
        const border = Math.max(2, Math.floor(width / 64));
        if (x < border || y < border || x >= width - border || y >= height - border) return WHITE;
        const gx = Math.floor((x - left) / unit);
        const gy = Math.floor((y - top) / unit);
        if (gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && glyph[gy][gx] === '1') return WHITE;
        const bar = y > border * 2 && y < border * 2 + unit && (x - border * 2) % (unit * 2) < unit;
        if (bar && x < border * 2 + step * unit * 2) return WHITE;
        return colour;
    });
}

/** The floor's flat Render picture: each room's box a plain, darker patch of its colour, so the
 * flat drawing and the close one read as two different pictures of the same room. */
function flatPicture(closeUp, size) {
    const [vbW, vbH] = [1000, 1000];
    const inRoom = (x, y) =>
        Object.entries(closeUp.cells).find(([, { box }]) => {
            const [bx, by, bw, bh] = box;
            const [ux, uy] = [(x / size) * vbW, (y / size) * vbH];
            return ux >= bx && ux < bx + bw && uy >= by && uy < by + bh;
        });
    return raster(size, size, (x, y) => {
        const room = inRoom(x, y);
        return room ? ROOMS[room[0]].colour.map(c => Math.floor(c * 0.45)) : [24, 34, 52];
    });
}

/** The layer's closeUp, read from the demo game's manifest. */
export function demoCloseUp(root = DEMO_CLOSEUP_GAME_DIR) {
    const game = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    const layer = game.locations.woodfall_temple.map.layers.find(l => l.id === DEMO_CLOSEUP_LAYER);
    if (!layer?.closeUp) throw new Error(`the demo game has no ${DEMO_CLOSEUP_LAYER} with closeUp`);
    return layer.closeUp;
}

/** Every generated picture by file name (`maps/<name>`): the floor's Render and each room's sizes. */
export function demoCloseUpFiles(closeUp = demoCloseUp()) {
    const files = new Map([[`${DEMO_CLOSEUP_LAYER}.png`, flatPicture(closeUp, 256)]]);
    for (const [cell, { images }] of Object.entries(closeUp.cells))
        images.forEach((image, i) =>
            files.set(`${image.id}.png`, closePicture(cell, i + 1, image.width, image.height)),
        );
    return files;
}

/** Writes them into the `maps/` folder of the demo game that has them, and nothing for another. */
export function writeDemoCloseUps(gameId, mapsDir) {
    if (gameId !== path.basename(DEMO_CLOSEUP_GAME_DIR)) return;
    for (const [name, bytes] of demoCloseUpFiles())
        fs.writeFileSync(path.join(mapsDir, name), bytes);
}
