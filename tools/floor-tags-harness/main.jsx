/*
 * The real Map panel over a made-up three-floor place (the demo's packs hold none like it), built
 * and driven by tools/ui-check-floor-tags.mjs. Floor 2 has a door down with a pin on it, a locked
 * stair up with a pin on it, and a row of five holes with pins among them: what #603's review
 * found covered Woodfall's and the Fire Temple's tags. Every name and number here is invented.
 */
import { createRoot } from 'react-dom/client';
import '../../packages/web/src/styles.css';
import '../../packages/web/src/widgets/guide.css';
import { MapPanel } from '../../packages/web/src/map/MapPanel.tsx';
import { mapPanelProps } from '../../packages/web/src/testing/mapPanelProps.ts';
import { pin, state } from '../../packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from '../../packages/web/src/testing/spoilers.tsx';

const square = floor => ({ floor, loops: [[0, 0, 400, 0, 400, 300, 0, 300]] });
const link = (x, z, toLayer, over = {}) => ({
    from: 0,
    to: 0,
    a: [x, z - 12],
    b: [x, z + 12],
    kind: 'door',
    toLayer,
    dest: [x, z],
    ...over,
});
const holes = [150, 165, 180, 195, 210].map(x => link(x, 220, 'f1', { kind: 'drop' }));
/* 1F: two ways near the map's top edge, under the floor buttons and beside them (MAP-522) */
const TOP_EDGE = [link(14, 14, 'f2'), link(150, 48, 'f3')];
const GRAPHS = {
    f1: { schemaVersion: 1, areas: [square(0)], links: [link(300, 150, 'f2'), ...TOP_EDGE] },
    f2: {
        schemaVersion: 1,
        areas: [square(10)],
        links: [
            link(70, 80, 'f1'),
            link(330, 80, 'f3', {
                requires: { flag: 'key' },
                requiresLabel: 'the small key from the far room',
            }),
            ...holes,
        ],
    },
    f3: { schemaVersion: 1, areas: [square(20)], links: [] },
    /* 4F: ten ways close together to three floors: an open door, a locked one and a drop to each,
     * and a second locked one to 1F (#629) */
    f4: {
        schemaVersion: 1,
        areas: [square(30)],
        links: [
            ...['f1', 'f2', 'f3'].flatMap((to, i) => {
                const [x, z] = [120 + i * 16, 120 + (i % 2) * 8];
                return [
                    link(x, z, to),
                    link(x + 7, z + 13, to, { requires: { flag: 'key' } }),
                    link(x - 6, z + 26, to, { kind: 'drop' }),
                ];
            }),
            link(168, 140, 'f1', { requires: { flag: 'other' }, requiresLabel: 'the other key' }),
        ],
    },
};
window.fetch = url => {
    const id = /navs\/([^./]+)\.json/.exec(String(url))?.[1];
    return Promise.resolve(
        id && GRAPHS[id] ? Response.json(GRAPHS[id]) : new Response('', { status: 404 }),
    );
};

const base = mapPanelProps().mapConfig.layers[0];
const pinAt = (id, x, z, extra = {}) =>
    pin(id, { world: [x, 10, z], label: `Pin ${id}`, ...extra });
const floor = (id, n, y, landmarks) => ({
    ...base,
    id,
    name: `${n}F`,
    yRange: y,
    affine: [1, 0, 0, 0, 1, 0],
    landmarks: [...base.landmarks.filter(l => l.kind === 'calibration'), ...landmarks],
});
const mapConfig = {
    viewBox: [400, 300],
    hysteresisMs: 0,
    layers: [
        floor('f1', 1, [-5, 5], [pinAt('stairs', 300, 150)]),
        floor(
            'f2',
            2,
            [5, 15],
            [
                pinAt('door', 70, 80),
                pinAt('lock', 330, 80),
                pinAt('h1', 165, 220),
                pinAt('h2', 195, 220),
                pinAt('h3', 180, 235),
            ],
        ),
        floor('f3', 3, [15, 25], []),
        /* three pins close together: at the opening zoom they are one count (#651) */
        floor(
            'f4',
            4,
            [25, 35],
            [pinAt('c1', 128, 118), pinAt('c2', 134, 122), pinAt('c3', 140, 118)],
        ),
    ],
};
const crowd = window.location.hash === '#crowd';
const gameState = state({ position: null });
const props = mapPanelProps({
    mapConfig,
    gameState,
    localNavs: new Set(['f1', 'f2', 'f3', 'f4']),
    /* #crowd: the player stands on 4F among its signs (#651) */
    positionRef: {
        current: crowd
            ? { x: 150, y: 30, z: 128, headingDeg: 0 }
            : { x: 200, y: 10, z: 100, headingDeg: 0 },
    },
    yCoord: crowd ? 30 : 10,
});
createRoot(document.getElementById('app')).render(
    <div className="fm-shell">
        <main className="fm-main">
            {underSpoilers(<MapPanel {...props} />, scopeAt('all', { state: gameState }))}
        </main>
    </div>,
);
