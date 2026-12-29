#!/usr/bin/env node
/*
 * Lays out the pictures of the app's entry in Steam (docs/specs/steam-entry.md, STEAMENTRY-23) from
 * Mabel's own designs in tools/steam-art/: icon.svg, word.png (the name) and logo.png (the two side
 * by side), as the maintainer chose them. Nothing is drawn here: the backdrop is the map inside the
 * icon, enlarged, repeated sideways and darkened. The results are in the web app's public folder because that folder is
 * in every bundle, install and deploy already.
 * What they were made from goes in deploy/steam-art.json: tests/steam-art.test.ts fails when a design
 * changes and they aren't made again. Run by hand then:
 *   node tools/make-steam-art.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Of } from './make-app-icons.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STEAM_ART_FOLDER = 'packages/web/public/steam';
export const STEAM_ART_RECORD = 'deploy/steam-art.json';
export const STEAM_ART_DESIGNS = ['icon.svg', 'word.png', 'logo.png'].map(
    name => `tools/steam-art/${name}`,
);

/* the icon's own dark, behind its map */
const DARK = '23, 19, 15';

/** The map inside the icon: what it draws within its circle. */
export function mapOf(iconSvg) {
    const map = /<g clip-path="url\(#c1\)">(.*?)<\/g><circle/s.exec(iconSvg)?.[1];
    if (!map) throw new Error('icon.svg: no map inside its circle');
    return map;
}

const copyOf = i =>
    `<use href="#map" transform="${i % 2 === 0 ? `translate(${i * 100})` : `translate(${(i + 1) * 100}) scale(-1 1)`}"/>`;
/* the map as high as the picture, going on sideways as its own mirror image so its walls meet, with
 * `shade` laid on it so what stands on it reads */
const backdrop = shade =>
    `<svg style="position:absolute;height:100%;aspect-ratio:1;left:50%;transform:translateX(-50%)" viewBox="0 0 100 100" overflow="visible">
<defs><clipPath id="one"><rect width="100.05" height="100"/></clipPath><g id="map" clip-path="url(#one)"><rect width="100.05" height="100" fill="rgb(${DARK})"/>MAP</g></defs>
${[-2, -1, 0, 1, 2].map(copyOf).join('')}</svg>
<div style="position:absolute;inset:0;background:${shade}"></div>`;
const shadeOf = (direction, ...stops) =>
    `linear-gradient(${direction}, ${stops.map(([at, alpha]) => `rgba(${DARK}, ${alpha}) ${at}%`).join(', ')})`;
const placed = (design, { left, top, width }) =>
    `<img style="position:absolute;left:${left}px;top:${top}px;width:${width}px" src="${design}">`;

/** Each picture: its size (Steam's own), and what is laid on it. */
export const STEAM_ART = {
    icon: {
        width: 256,
        height: 256,
        clear: true,
        body: placed('ICON', { left: 0, top: 0, width: 256 }),
    },
    poster: {
        width: 600,
        height: 900,
        clear: false,
        body:
            backdrop(shadeOf('180deg', [0, 0.35], [50, 0.5], [68, 0.9], [100, 0.95])) +
            placed('ICON', { left: 130, top: 170, width: 340 }) +
            placed('WORD', { left: 65, top: 595, width: 470 }),
    },
    banner: {
        width: 920,
        height: 430,
        clear: false,
        body:
            backdrop(shadeOf('90deg', [0, 0.45], [35, 0.65], [55, 0.9], [100, 0.92])) +
            placed('ICON', { left: 60, top: 90, width: 250 }) +
            placed('WORD', { left: 350, top: 122, width: 520 }),
    },
    /* the map alone: Steam lays the logo, icon and name, over its left half */
    background: {
        width: 1920,
        height: 620,
        clear: false,
        body: backdrop(shadeOf('90deg', [0, 0.88], [45, 0.7], [100, 0.3])),
    },
};
export const STEAM_ART_KINDS = [...Object.keys(STEAM_ART), 'logo'];
export const steamArtFile = kind => `${STEAM_ART_FOLDER}/${kind}.png`;

async function main() {
    const { chromium } = await import('playwright');
    const read = file => fs.readFileSync(path.join(REPO, file));
    const [icon, word, logo] = STEAM_ART_DESIGNS.map(read);
    const map = mapOf(icon.toString('utf8'));
    fs.mkdirSync(path.join(REPO, STEAM_ART_FOLDER), { recursive: true });
    /* the logo is the design itself */
    fs.writeFileSync(path.join(REPO, steamArtFile('logo')), logo);
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        for (const [kind, { width, height, clear, body }] of Object.entries(STEAM_ART)) {
            await page.setViewportSize({ width, height });
            await page.setContent(
                `<body style="margin:0">${body
                    .replaceAll('MAP', map)
                    .replaceAll('ICON', `data:image/svg+xml;base64,${icon.toString('base64')}`)
                    .replaceAll(
                        'WORD',
                        `data:image/png;base64,${word.toString('base64')}`,
                    )}</body>`,
            );
            await page.evaluate(() => Promise.all([...document.images].map(i => i.decode())));
            const png = await page.screenshot({ omitBackground: clear });
            fs.writeFileSync(path.join(REPO, steamArtFile(kind)), png);
        }
    } finally {
        await browser.close();
    }
    /* the pictures' own sha256s too, so one edited by hand is caught as well */
    const hashes = files => Object.fromEntries(files.map(file => [file, sha256Of(read(file))]));
    const record = {
        from: hashes(STEAM_ART_DESIGNS),
        made: hashes(STEAM_ART_KINDS.map(steamArtFile)),
    };
    fs.writeFileSync(path.join(REPO, STEAM_ART_RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
