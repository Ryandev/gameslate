/*
 * The Map bars check's page, drawn offline: the real components bundled and rendered to markup.
 * Split from ui-check-map-bars.mjs so a test can draw it without a browser or a build (a prop the
 * components start to need then fails `yarn check`, not only ui:demo, #499).
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* the real components, drawn to markup: two bosses with amounts over 1,000, a level counter pair */
export const ENTRY = `
import { renderToStaticMarkup } from 'react-dom/server';
import { MapTopBar } from './packages/web/src/map/MapChrome.tsx';
import { MapStatusBars } from './packages/web/src/map/MapStatusBars.tsx';
import { VitalsStrip } from './packages/web/src/widgets/VitalsStrip.tsx';
import { levelProgressFor } from './packages/web/src/levelProgress.ts';
import { oneLayerMap } from './packages/web/src/testing/fixtures.ts';
import { FloorUnvisitedLine } from './packages/web/src/map/MapFloorUnvisited.tsx';

const catalogue = { levelProgress: { toNext: 'next', step: 'step', level: 'lv' } };
const boss = (id, label, left, full) => ({ id, label, x: 0, y: 0, z: 0, boss: true, health: { left, full } });
const bosses = [boss('a', 'Doppleganger10', 8450, 12000), boss('b', 'Slogra', 300, 1200)];
const gameState = (enemies) => ({ counters: { next: 174, step: 400, lv: 11 }, enemies });
const noop = () => undefined;
const floorsOf = n => Array.from({ length: n }, (_, i) => ({ id: 'f' + i, name: (i + 1) + 'F', levelAbove: undefined }));

export function bars(variant) {
    const state = gameState(variant.bosses === 0 ? [] : variant.bosses === 1 ? bosses.slice(0, 1) : bosses);
    const p = { catalogue: variant.level ? catalogue : { }, gameState: state, actorNotes: null, mapConfig: oneLayerMap([]), mapOptions: { showLevelBar: true } };
    return renderToStaticMarkup(
        <div className="fm-map-panel" style={{ height: variant.stageHeight ?? 600 }}><div className="map-stage">
            <MapTopBar floors={variant.floors ? floorsOf(variant.floorCount ?? 3) : []} activeFloorId="f0" onSelectFloor={noop}
                noteActive={false} onNote={noop} nudgeActive={false} onNudge={noop}
                place={variant.title ? { title: variant.title } : variant.viewed ? { title: variant.viewed, viewed: { tabs: variant.floors ? [{ id: 'w', label: 'Whole map' }, { id: 'l', label: 'Local map' }] : [{ id: '', label: 'Save Room' }], onPick: noop } } : { title: 'Outer Wall' }} optionsOpen={false} onToggleOptions={noop}>
                <MapStatusBars p={p} />
                {variant.unvisited && <FloorUnvisitedLine />}
            </MapTopBar>
        </div></div>,
    );
}

export function strip() {
    const level = levelProgressFor(catalogue, gameState([]));
    return renderToStaticMarkup(
        <VitalsStrip vitals={[{ role: 'health', label: 'Health', pct: 85 }, { role: 'magic', label: 'Magic', pct: 100 }]}
            context="Adult" levelProgress={level} />,
    );
}
`;

/* the same bar mounted for real in a browser, where the floors' fit is measured (MAP-16, MAP-310) */
export const LIVE = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapTopBar } from './packages/web/src/map/MapChrome.tsx';
const noop = () => undefined;
window.mountBars = (variant) => {
    const tabs = variant.floors ? [{ id: 'w', label: 'Whole map' }, { id: 'l', label: 'Local map' }] : [{ id: '', label: 'Save Room' }];
    flushSync(() => createRoot(document.body).render(
        <div className="fm-map-panel"><div className="map-stage">
            <MapTopBar floors={[]} activeFloorId="a" onSelectFloor={noop} noteActive={false} onNote={noop}
                nudgeActive={false} onNudge={noop} optionsOpen={false} onToggleOptions={noop}
                place={{ title: variant.viewed, viewed: { tabs, onPick: noop } }} />
        </div></div>,
    ));
};
`;

/** The live bar's script, for a page's own <script>. */
export async function liveScript() {
    const out = await build({
        stdin: { contents: LIVE, resolveDir: ROOT, loader: 'tsx', sourcefile: 'map-bars-live.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** `dir` is where the bundle is written, and must sit inside the repo so its requires resolve (a test gives its own). */
export async function drawn(dir = path.join(ROOT, '.harness')) {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'map-bars-entry.tsx',
        },
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'node',
        jsx: 'automatic',
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    /* inside the repo so the bundle's requires (react-dom/server) resolve; a name of its own per
       call, so two runs at once (yarn check beside ui:demo) never overwrite each other (DEMO-61) */
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `map-bars-entry-${process.pid}-${randomUUID()}.cjs`);
    fs.writeFileSync(file, out.outputFiles[0].text);
    try {
        return createRequire(import.meta.url)(file);
    } finally {
        fs.rmSync(file, { force: true });
    }
}
