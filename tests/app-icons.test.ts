import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    APP_ICON_PNGS,
    ICON_ICO,
    ICON_RECORD,
    ICON_SIZES,
    ICON_SMALL_SVG,
    ICON_SVG,
    icoImages,
    icoOf,
    outerColour,
    pngInfo,
    TOUCH_ICON_PNG,
    TOUCH_ICON_SIZE,
} from '../tools/make-app-icons.mjs';

/*
 * The raster copies of the web app's icon (tools/make-app-icons.mjs): the Windows tray's .ico
 * (TRAY-10) and the iPhone's home-screen PNG (SHELL-18), drawn from icon.svg by one tool, never
 * by hand. A change to the SVG without drawing them again fails here.
 */

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(repo, rel));
const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const RecordSchema = (value: unknown) => {
    if (typeof value !== 'object' || value === null) throw new Error('no record');
    return {
        sha256: Reflect.get(value, 'sha256'),
        small: Reflect.get(value, 'small'),
        drawn: Reflect.get(value, 'drawn'),
    };
};
const record = RecordSchema(JSON.parse(read(ICON_RECORD).toString('utf8')));
const AGAIN = 'node tools/make-app-icons.mjs';

describe('the app icons drawn from icon.svg', () => {
    it(`TRAY-10, SHELL-18: were drawn from the icon.svg there now (else: ${AGAIN})`, () => {
        expect(record.sha256).toBe(sha256(read(ICON_SVG)));
        expect(record.small).toBe(sha256(read(ICON_SMALL_SVG)));
        expect(record.drawn).toEqual({
            [ICON_ICO]: sha256(read(ICON_ICO)),
            [TOUCH_ICON_PNG]: sha256(read(TOUCH_ICON_PNG)),
            ...Object.fromEntries(APP_ICON_PNGS.map(i => [i.file, sha256(read(i.file))])),
        });
    });

    it('TRAY-10: the .ico holds a PNG at each size the tray and Explorer ask for', () => {
        const images = icoImages(read(ICON_ICO));
        expect(images.map(i => i.size)).toEqual(ICON_SIZES);
        for (const i of images) {
            expect(i.isPng).toBe(true);
            expect(i.width).toBe(i.size);
        }
    });

    it('TRAY-10: an .ico of PNGs reads back as written (a 256 px image is listed as 0)', () => {
        const png = (size: number) => {
            const b = Buffer.alloc(24);
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
            b.writeUInt32BE(size, 16);
            return b;
        };
        const ico = icoOf([
            { size: 16, png: png(16) },
            { size: 256, png: png(256) },
        ]);
        expect(ico.readUInt8(6 + 16)).toBe(0);
        expect(icoImages(ico).map(i => [i.size, i.width, i.isPng])).toEqual([
            [16, 16, true],
            [256, 256, true],
        ]);
    });

    it("SHELL-18: an iPhone's home screen gets a 180 px opaque PNG, and the SVG stays the favicon and the manifest's icon (relative, so it resolves below a project site's folder too)", () => {
        expect(pngInfo(read(TOUCH_ICON_PNG))).toEqual({
            width: TOUCH_ICON_SIZE,
            height: TOUCH_ICON_SIZE,
            alpha: false,
        });
        const html = read('packages/web/index.html').toString('utf8');
        expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
        expect(html).toContain('<link rel="icon" type="image/svg+xml" href="/icon.svg" />');
        const manifest = read('packages/web/public/manifest.webmanifest').toString('utf8');
        const png = (size: number, purpose: string) => ({
            src: `icon-${size}.png`,
            sizes: `${size}x${size}`,
            type: 'image/png',
            purpose,
        });
        expect(JSON.parse(manifest).icons).toEqual([
            png(192, 'any'),
            png(512, 'any'),
            png(512, 'maskable'),
            { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ]);
        for (const { size, file } of APP_ICON_PNGS)
            expect(pngInfo(read(file))).toEqual({ width: size, height: size, alpha: false });
    });

    it("SHELL-18: the touch icon's background is the SVG's own outer colour", () => {
        expect(outerColour(read(ICON_SVG).toString('utf8'))).toBe('#fbfaf7');
        expect(() => outerColour('<svg><circle fill="#000000"/></svg>')).toThrow(/no first <rect>/);
    });
});

describe('the app on a home screen', () => {
    it('PAIRING-81: an icon opens the plain address, not the page it was added from', () => {
        const manifest: unknown = JSON.parse(
            read('packages/web/public/manifest.webmanifest').toString('utf8'),
        );
        expect(manifest).toMatchObject({ start_url: './', scope: './' });
    });
});
