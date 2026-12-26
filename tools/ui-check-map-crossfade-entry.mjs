/*
 * The crossfade check's page script (MAP-430): the real useFloorCrossfade and FloorLayers mounted
 * in a browser over two floors that are plain coloured boxes, with a pin that is in neither layer.
 * Split from ui-check-map-crossfade.mjs so a test can bundle it without a browser.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const LIVE = `
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useFloorCrossfade } from './packages/web/src/hooks/useFloorCrossfade.ts';
import { prefersReducedMotion } from './packages/web/src/hooks/prefersReducedMotion.ts';
import { FloorLayers } from './packages/web/src/map/MapBaseFloors.tsx';

const VB = [1000, 800];
const floor = id => ({
    id, name: id, priority: 0, rooms: [], svg: id + '.svg', affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0, headingSign: 1,
    landmarks: [
        { id: 'p', label: 'p', world: [100, 0, 100] },
        { id: 'q', label: 'q', world: [300, 0, 100] },
        { id: 'r', label: 'r', world: [200, 0, 400] },
    ],
});
const FLOORS = { f1: floor('f1'), f2: floor('f2'), f3: floor('f3') };
const noop = () => undefined;
const picture = id => <div className="picture" data-floor={id} style={{ width: '100%', height: '100%', background: '#456' }} />;

let setId = noop;
let setDrawn = noop;
let setPlaceOf = noop;
function Stage() {
    const [id, set] = useState('f1');
    const [place, setPlace] = useState('temple');
    const [drawn, setDrawnState] = useState(true);
    setId = set;
    setDrawn = setDrawnState;
    setPlaceOf = setPlace;
    const layer = FLOORS[id];
    const { outgoing, fading } = useFloorCrossfade({
        layer, snapshot: id, viewBox: VB, enabled: true, reducedMotion: prefersReducedMotion(),
        place, ready: drawn, onSwitch: noop, onSettled: noop,
    });
    return (
        <>
            <FloorLayers layer={layer} outgoing={outgoing} fading={fading} shown={picture(id)} leaving={o => picture(o.snapshot)} />
            <div id="pin" style={{ position: 'absolute', left: 40, top: 40, width: 20, height: 20, background: 'red' }} />
        </>
    );
}
window.mountStage = () => {
    flushSync(() => createRoot(document.getElementById('viewport')).render(<Stage />));
};
/* hold: the new floor's picture is not drawn until release(); place: the floor is of another place */
window.setFloor = (id, hold, place) => flushSync(() => {
    if (place) setPlaceOf(place);
    setId(id);
    setDrawn(!hold);
});
window.release = () => flushSync(() => setDrawn(true));
`;

/** The page script, for a page's own <script>. */
export async function crossfadeScript() {
    const out = await build({
        stdin: {
            contents: LIVE,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'map-crossfade-live.tsx',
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
