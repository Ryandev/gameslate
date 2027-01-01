/*
 * MAP-02: tilting the map into 3D keeps the page's dark background; it never turns white. On its
 * own page, the check gives the game's map layers a hand-made mesh (one empty triangle and a 1x1
 * atlas, no game data), so the map offers Tilt, and samples the 3D canvas where nothing is drawn.
 * The shared demo page keeps its approved map, which has no mesh.
 */
import { reach, reachedBy } from './demo-reach.mjs';
import { detailsMeasured } from './ui-check-missions.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { placeholderPng } from './ui-check-slots.mjs';

/** A probe that found nothing to measure on any game fails loud (MAP-02, MISSIONS-18). */
export function unmeasured() {
    const none = [];
    if (reachedBy('tilt').size === 0) none.push('[all] MAP-02 found no map to tilt');
    if (detailsMeasured() === 0) none.push('[all] MISSIONS-18 found no mission row to measure');
    return none;
}

/** GS3D version 1 with one degenerate triangle: drawn, it covers nothing. */
export function emptyMesh() {
    const header = Buffer.alloc(32);
    header.write('GS3D', 0, 'latin1');
    header.writeUInt32LE(1, 4);
    header.writeUInt32LE(3, 8);
    return Buffer.concat([header, Buffer.alloc(3 * 36)]);
}

/** The map layer ids the game's local manifest names; the check runs only on games with one. */
export async function mapLayerIds(origin, game) {
    const resp = await fetch(`${origin}/local-assets/${game}/manifest.json`);
    if (!resp.ok) throw new Error(`MAP-02: ${game}'s local manifest: HTTP ${resp.status}`);
    const manifest = await resp.json();
    return Object.values(manifest.locations ?? {}).flatMap(loc =>
        (loc.map?.layers ?? []).map(layer => layer.id),
    );
}

/** A page of its own on which every map layer has the empty mesh, or null with no layers. */
async function pageWithMesh(shared, game) {
    const origin = new URL(shared.url()).origin;
    const layers = await mapLayerIds(origin, game);
    if (layers.length === 0) return null;
    const resp = await fetch(`${origin}/local-assets/${game}/assets-manifest.json`);
    /* a fixture with no assets list (404) has no built assets: an empty one is its real state */
    if (!resp.ok && resp.status !== 404)
        throw new Error(`MAP-02: ${game}'s assets list: HTTP ${resp.status}`);
    const real = resp.ok ? await resp.json() : {};
    const page = await shared.context().newPage();
    await page.route(`**/local-assets/${game}/assets-manifest.json`, r =>
        r.fulfill({ json: { ...real, meshes: layers, imageExt: 'png' } }),
    );
    await page.route(`**/local-assets/${game}/meshes/*.bin*`, r =>
        r.fulfill({ body: emptyMesh(), contentType: 'application/octet-stream' }),
    );
    await page.route(`**/local-assets/${game}/meshes/*.png*`, r =>
        r.fulfill({ body: placeholderPng(1), contentType: 'image/png' }),
    );
    await page.goto(shared.url());
    await page.waitForSelector('[data-panel-tab]');
    return page;
}

const luminance = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** The canvas's four corners, inset past any border, as [r, g, b]. */
async function cornerColours(page, canvas) {
    const shot = await canvas.screenshot();
    return page.evaluate(async b64 => {
        const img = new window.Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = window.document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const inset = 8;
        return [
            [inset, inset],
            [img.width - inset - 1, inset],
            [inset, img.height - inset - 1],
            [img.width - inset - 1, img.height - inset - 1],
        ].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    }, shot.toString('base64'));
}

export async function checkMapTilt(shared, game, expect) {
    const page = await pageWithMesh(shared, game);
    if (!page) return;
    try {
        await openPanel(page, 'Map');
        const tilt = page.locator('button[title^="Tilt 3D"]');
        const offered = await tilt
            .first()
            .waitFor({ timeout: 5000 })
            .then(() => true)
            .catch(() => false);
        if (!offered) return expect(game, false, 'MAP-02: a map with a mesh offers no Tilt');
        await tilt.first().click();
        const canvas = page.locator('canvas.map-webgl-canvas').first();
        const drawn = await canvas
            .waitFor({ timeout: 3000 })
            .then(() => true)
            .catch(() => false);
        if (!drawn) return expect(game, false, 'MAP-02: Tilt drew no 3D canvas');
        reach('tilt');
        await page.waitForTimeout(500);
        const light = (await cornerColours(page, canvas)).filter(p => luminance(p) > 0.6);
        expect(
            game,
            light.length === 0,
            `MAP-02: the tilted map is light at ${light.length} of 4 corners (rgb ${light[0]?.join(', ')})`,
        );
    } finally {
        await page.close();
    }
}
