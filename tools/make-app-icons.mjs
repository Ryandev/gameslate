#!/usr/bin/env node
/*
 * Draws the raster copies of the web app's own icon (packages/web/public/icon.svg), so every place
 * shows the icon the page does: the Windows tray and app icon (deploy/windows/mabel.ico,
 * docs/specs/windows-tray.md, TRAY-10), and the 180 px PNG an iPhone or iPad puts on its home
 * screen (packages/web/public/apple-touch-icon.png, SHELL-18: iOS ignores an SVG there). The PNG is
 * opaque, on the SVG's own outer colour: iOS rounds the corners itself and fills transparent ones
 * black. Chromium draws the SVG at each size Windows asks for (the tray's 16-32 px at 100-200%
 * scaling, Explorer's 48 and 256), and the .ico holds them as PNGs (Windows Vista and later read
 * those). The SVG's sha256 goes in deploy/app-icons.json: tests/app-icons.test.ts fails when the SVG
 * changes and the copies aren't drawn again. Run by hand after changing the SVG:
 *   node tools/make-app-icons.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ICON_SVG = 'packages/web/public/icon.svg';
/** The same icon with no fine lines, for the .ico's small sizes: the detail turns to mud there. */
export const ICON_SMALL_SVG = 'deploy/windows/icon-small.svg';
export const SMALL_UP_TO_PX = 40;
export const ICON_ICO = 'deploy/windows/mabel.ico';
export const ICON_RECORD = 'deploy/app-icons.json';
export const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
export const TOUCH_ICON_PNG = 'packages/web/public/apple-touch-icon.png';
export const TOUCH_ICON_SIZE = 180;
/** The manifest's PNGs, opaque and square: a phone cuts them to its own shape (SHELL-18). */
export const APP_ICON_PNGS = [192, 512].map(size => ({
    size,
    file: `packages/web/public/icon-${size}.png`,
}));

/** The fill of the SVG's first shape: its outer colour, behind the opaque touch icon. */
export function outerColour(svgText) {
    const fill = /<rect\b[^>]*\bfill="(#[0-9A-Fa-f]{6})"/.exec(svgText)?.[1];
    if (!fill) throw new Error(`${ICON_SVG}: no first <rect> with a #rrggbb fill`);
    return fill;
}

/** A PNG's width and height, and whether its pixels carry alpha (colour type 4 or 6). */
export function pngInfo(png) {
    const colourType = png.readUInt8(25);
    return {
        width: png.readUInt32BE(16),
        height: png.readUInt32BE(20),
        alpha: colourType === 4 || colourType === 6,
    };
}

/** An .ico of PNG images ({ size, png }), largest last. */
export function icoOf(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2); /* an icon, not a cursor */
    header.writeUInt16LE(images.length, 4);
    const entries = [];
    let offset = 6 + 16 * images.length;
    for (const { size, png } of images) {
        const entry = Buffer.alloc(16);
        entry.writeUInt8(size >= 256 ? 0 : size, 0); /* 0 means 256 */
        entry.writeUInt8(size >= 256 ? 0 : size, 1);
        entry.writeUInt8(0, 2);
        entry.writeUInt8(0, 3);
        entry.writeUInt16LE(1, 4); /* colour planes */
        entry.writeUInt16LE(32, 6); /* bits per pixel */
        entry.writeUInt32LE(png.length, 8);
        entry.writeUInt32LE(offset, 12);
        entries.push(entry);
        offset += png.length;
    }
    return Buffer.concat([header, ...entries, ...images.map(i => i.png)]);
}

/** The images an .ico holds: { size, offset, bytes, isPng }, from its directory. */
export function icoImages(ico) {
    if (ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) throw new Error('not an .ico');
    const count = ico.readUInt16LE(4);
    return Array.from({ length: count }, (_, i) => {
        const at = 6 + 16 * i;
        const size = ico.readUInt8(at) || 256;
        const bytes = ico.readUInt32LE(at + 8);
        const offset = ico.readUInt32LE(at + 12);
        const isPng = ico
            .subarray(offset, offset + 8)
            .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        return { size, offset, bytes, isPng, width: isPng ? ico.readUInt32BE(offset + 16) : 0 };
    });
}

export const sha256Of = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function main() {
    const { chromium } = await import('playwright');
    const svg = fs.readFileSync(path.join(REPO, ICON_SVG));
    const small = fs.readFileSync(path.join(REPO, ICON_SMALL_SVG));
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const draw = async (size, background, from = svg) => {
            await page.setViewportSize({ width: size, height: size });
            await page.setContent(
                `<html><body style="margin:0;background:${background}"><img width="${size}" height="${size}" style="display:block" src="data:image/svg+xml;base64,${from.toString('base64')}"></body></html>`,
            );
            await page.waitForFunction(() => document.images[0]?.complete);
            return page.screenshot({ omitBackground: background === 'transparent' });
        };
        const images = [];
        for (const size of ICON_SIZES) {
            const from = size <= SMALL_UP_TO_PX ? small : svg;
            images.push({ size, png: await draw(size, 'transparent', from) });
        }
        const ico = icoOf(images);
        const outer = outerColour(svg.toString('utf8'));
        const pngs = [];
        for (const { size, file } of [
            { size: TOUCH_ICON_SIZE, file: TOUCH_ICON_PNG },
            ...APP_ICON_PNGS,
        ])
            pngs.push({ file, png: await draw(size, outer) });
        fs.writeFileSync(path.join(REPO, ICON_ICO), ico);
        for (const { file, png } of pngs) fs.writeFileSync(path.join(REPO, file), png);
        /* the copies' own sha256s too, so one edited by hand is caught as well */
        const record = {
            from: ICON_SVG,
            sha256: sha256Of(svg),
            small: sha256Of(small),
            drawn: {
                [ICON_ICO]: sha256Of(ico),
                ...Object.fromEntries(pngs.map(p => [p.file, sha256Of(p.png)])),
            },
        };
        fs.writeFileSync(path.join(REPO, ICON_RECORD), `${JSON.stringify(record, null, 2)}\n`);
        console.log(`${ICON_ICO}: ${ICON_SIZES.join(', ')} px from ${ICON_SVG}`);
        for (const { file } of pngs) console.log(`${file} from ${ICON_SVG}`);
    } finally {
        await browser.close();
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
