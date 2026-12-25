#!/usr/bin/env node
/*
 * Offline check of the Map's place plate (docs/specs/map.md, MAP-210, MAP-211), at a phone
 * (390 x 844) in Chromium and WebKit, in the real built CSS. A long name ("Dragon Roost Cavern
 * Gohma Boss Room") is drawn through the real MapTopBar. The plate's clip box (its padding box,
 * where overflow cuts) may be no taller than two lines, so no part of a third line shows under the
 * second; it must really be two lines, and it carries the full name as its title. No screenshot is
 * taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-place-plate.mjs`.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const NAME = 'Dragon Roost Cavern Gohma Boss Room';
/* sub-pixel rounding is not a sliver of a third line */
const SLACK = 0.75;

const ENTRY = `
import { renderToStaticMarkup } from 'react-dom/server';
import { MapTopBar } from './packages/web/src/map/MapChrome.tsx';
const noop = () => undefined;
export function bar(title) {
    return renderToStaticMarkup(
        <div className="fm-map-panel"><div className="map-stage">
            <MapTopBar floors={[]} activeFloorId="a" onSelectFloor={noop}
                noteActive={false} onNote={noop} nudgeActive={false} onNudge={noop}
                place={{ title }} optionsOpen={false} onToggleOptions={noop} />
        </div></div>,
    );
}
`;

async function drawn() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'plate-entry.tsx' },
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'node',
        jsx: 'automatic',
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    const file = path.join(ROOT, '.harness', 'place-plate-entry.cjs');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out.outputFiles[0].text);
    return createRequire(import.meta.url)(file);
}

/* runs in the page */
function measure() {
    const el = document.querySelector('.map-place-caption');
    const s = window.getComputedStyle(el);
    const line = parseFloat(s.lineHeight);
    return {
        clip: el.clientHeight,
        line,
        textHeight: el.scrollHeight,
        title: el.getAttribute('title'),
    };
}

const failures = [];
const css = fs.readdirSync(ASSETS).find(f => f.endsWith('.css'));
if (!css) throw new Error('no built stylesheet: run `yarn build:web` first');
const sheet = fs.readFileSync(path.join(ASSETS, css), 'utf8');
const { bar } = await drawn();
let measured = 0;
for (const [engine, type] of [
    ['chromium', chromium],
    ['webkit', webkit],
]) {
    const browser = await type.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.setContent(
            `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body>${bar(NAME)}</body></html>`,
        );
        const m = await page.evaluate(measure);
        measured++;
        if (m.clip > 2 * m.line + SLACK)
            failures.push(
                `${engine}: the plate clips at ${m.clip}px, over two lines (${2 * m.line}px)`,
            );
        if (m.textHeight <= 2 * m.line + SLACK)
            failures.push(`${engine}: the long name fits two lines, so nothing was tested`);
        if (m.title !== NAME) failures.push(`${engine}: the plate's title is ${m.title}`);
    } finally {
        await browser.close();
    }
}
if (measured === 0) failures.push('nothing was measured');
if (failures.length > 0) {
    console.error(`ui-check-place-plate: ${failures.length} failures\n  ${failures.join('\n  ')}`);
    process.exit(1);
}
console.log(`ui-check-place-plate: ${measured} engines, no line cut through (MAP-210, MAP-211)`);
