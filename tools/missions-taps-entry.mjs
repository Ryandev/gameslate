/*
 * The page missions-taps.mjs taps, bundled for a browser: the real Walkthrough and the Map's route
 * bar mounted for real, so a tap does what it does in the app. Made-up steps and pictures, no
 * game's data.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Walkthrough } from './packages/web/src/widgets/Walkthrough.tsx';
import { MapBottomBar } from './packages/web/src/map/MapBottomBar.tsx';
import { stubGuide } from './packages/web/src/testing/guide.ts';
import { state } from './packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';

const svg = (fill) => 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="' + fill + '"/></svg>');
/* each step's own colours, so another step's picture is seen to be the wrong one */
const artOf = (step) => {
    const n = Number(step.id.slice(1));
    return { place: { url: svg('hsl(' + n * 40 + ' 20% 30%)'), at: { fu: 0.4, fv: 0.6 } }, subjects: [svg('hsl(' + n * 40 + ' 60% 40%)')] };
};
/* longer than any pack's step, so the words fill the big card */
const LONG = 'Melt the hall’s green door, light the three torches and pound the switch behind them: the pillar rises. '.repeat(5);
const step = (id, title) => ({ id, title, text: LONG, done: { flag: id }, pinId: id, needs: ['key', 'lamp', 'rope'] });
const walkthrough = { chapters: [
    { id: 'keep', title: 'The Keep', locationId: 'keep', steps: [
        step('k1', 'Take the key from the hall of the broken bridge'), step('k2', 'Climb the tower to the clock room'),
        step('k3', 'Find the cellar'), step('k4', 'Light the braziers'), step('k5', 'Reach the clock'),
        step('k6', 'Open the gate'), step('k7', 'Cross the bridge'), step('k8', 'Leave the keep'),
    ] },
] };
/* a finished step lists only the needs the player holds (MISSIONS-78): this player holds the key */
const s = state({ inventory: ['key'], flags: { k1: true, k2: false, k3: false, k4: false, k5: false, k6: false, k7: false, k8: false } });
const noop = () => undefined;
const root = () => {
    document.body.innerHTML = '<div id="host"></div>';
    return createRoot(document.getElementById('host'));
};

/* SPOILERS-78: a Show how tap is a reveal, kept and drawn again, as the app does */
window.mountWalkthrough = (level) => {
    const guide = stubGuide({ stepArt: artOf, hasStepArt: () => true, locationName: () => 'the Keep of the Broken Bridge' });
    const reveals = [];
    const host = root();
    const page = () => (
        <div id="scroller" style={{ height: '100vh', overflowY: 'auto' }}>
            <div style={{ maxWidth: 746, margin: '0 auto', padding: 16 }}>
                {underSpoilers(<Walkthrough walkthrough={walkthrough} state={s} ctx={{}} guide={guide} shuffling="plain" />,
                    scopeAt(level, { state: s, reveals: [...reveals] }),
                    (key) => { reveals.push(key); host.render(page()); })}
            </div>
        </div>
    );
    flushSync(() => host.render(page()));
};

/* MISSIONS-75, 76: a step before Show how in a place whose picture is mostly margin. The floor's
 * drawing is answered here; one of its two rooms isn't found on the "cut" floor. */
const ROOMS = { near: [80, 80], far: [780, 640] };
const FLOOR_SVG = (rooms) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 950">' + rooms
    .map((id) => '<path data-cell="' + id + '" d="M' + ROOMS[id] + ' h180 v180 h-180 Z" fill="#aaa"/>').join('') + '</svg>';
const GREEN = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="950">' +
    Object.values(ROOMS).map(([x, y]) => '<rect x="' + x + '" y="' + y + '" width="180" height="180" fill="#0f0"/>').join('') + '</svg>');
window.mountWholePlace = (floor) => {
    const cut = floor === 'cut';
    window.fetch = () => Promise.resolve(new Response(FLOOR_SVG(cut ? ['near', 'far'] : ['near'])));
    const now = state({ inventory: ['key'], flags: { ...s.flags, near: true, far: false } });
    const drawing = { planUrl: '/floor-' + floor + '.svg', viewBox: [1000, 950] };
    const exploredWhen = { near: { flag: 'near' }, far: { flag: 'far' } };
    const place = { url: GREEN, at: null, outline: drawing, ...(cut ? { cells: { ...drawing, layer: { exploredWhen }, state: now } } : {}) };
    const guide = stubGuide({ stepArt: () => ({ place, subjects: [] }), hasStepArt: () => true, locationName: () => 'the Keep of the Broken Bridge' });
    flushSync(() => root().render(
        <div style={{ maxWidth: 746, margin: '0 auto', padding: 16 }}>
            {underSpoilers(<Walkthrough walkthrough={walkthrough} state={now} ctx={{}} guide={guide} shuffling="plain" />,
                scopeAt('left', { state: now, visited: ['keep'], here: 'keep' }))}
        </div>,
    ));
};

window.mountRoute = (label, readout) => {
    const distance = { current: null };
    flushSync(() => root().render(
        <div className="fm-map-panel" style={{ height: 600 }}><div className="map-stage">
            <MapBottomBar bannerLabel={label} wayfinding onCenter={noop} navProblem={null} baseMap={{ pictureProblem: null, tilts: true }}
                activeLayer={{}} playerLayer={{}} onShowOwn={noop}
                p={{ mapsBuild: null, onClearOverlay: noop, onChangeMapOptions: noop, mapOptions: {}, gameState: null, mapConfig: { layers: [] } }}
                el={{ wayfindArrow: { current: null }, wayfindDist: distance }}
                v={{
                    camera: { toggleFollow: noop, resetView: noop },
                    hudState: { follow: false, zoomPct: 190, step: 1 },
                    base: { hasMeshLayer: true, modes: ['render', 'outline'], mode: 'render' },
                    isTiltedOrRotated: false, angles3d: { yawDeg: 0, pitchDeg: 90 }, setAngles3d: noop,
                    vectorFloorplan: null,
                }} />
        </div></div>,
    ));
    /* the Map's animation loop fills it on every frame */
    distance.current.textContent = readout;
};
`;

/** The page's script, for a <script> of its own. */
export async function tapsScript() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'missions-taps-entry.tsx',
        },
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
