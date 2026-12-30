/*
 * The flat sheet check's page (MAP-598): the real MapPanel over one floor whose only picture is a
 * mesh, its files asked for from the page's own origin as the app asks for them. Split from
 * ui-check-flat-sheet.mjs so another page of files can be put behind the same Map.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LIVE = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapPanel } from './packages/web/src/map/MapPanel.tsx';
import { mapPanelProps } from './packages/web/src/testing/mapPanelProps.ts';
import { state } from './packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';

/* over: the map, its place, the game and its state's flags and position */
window.mountMap = over => {
    const s = state({ position: null, ...over.state });
    const props = mapPanelProps({
        gameId: over.gameId, mapConfig: over.mapConfig, gameState: s,
        registryBaseUrl: '/local-assets/' + over.gameId,
        localMeshes: new Set(over.mapConfig.layers.map(l => l.id)),
        positionRef: { current: s.position },
    });
    flushSync(() => createRoot(document.getElementById('host')).render(
        underSpoilers(<MapPanel {...props} />, scopeAt('all', { state: s })),
    ));
};
`;

const SHEET = `
import { PAPER, sheetMesh } from './packages/web/src/testing/sheetMesh.ts';
/* the paper in two halves that meet down its middle, and the marks */
const [paper, ...marks] = PAPER;
const half = x => ({ ...paper, at: [x, 0, 100, 150], tile: [x, 0, 100, 150] });
window.sheetBytes = raisedBy => [
    ...sheetMesh([half(0), half(100), ...marks.map(p => ({ ...p, y: p.y + raisedBy }))]),
];
`;

async function bundled(contents, root) {
    const out = await build({
        stdin: { contents, resolveDir: root, loader: 'tsx', sourcefile: 'flat-sheet-live.tsx' },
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

/** The page script that mounts the Map. */
export const mapScript = (root = ROOT) => bundled(LIVE, root);
/** The page script that makes the made-up sheet's mesh. */
export const sheetScript = () => bundled(SHEET, ROOT);
