import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEMO_RENDER_FILE, demoRenderPng } from '../tools/make-demo-render.mjs';

const DIR = path.dirname(path.dirname(DEMO_RENDER_FILE));

describe('MAP-571: the demo has a generated Render picture on one floor', () => {
    it('is a small PNG made by tools/make-demo-render.mjs, byte for byte', () => {
        const file = fs.readFileSync(DEMO_RENDER_FILE);
        expect(file.equals(demoRenderPng())).toBe(true);
        expect(file.subarray(1, 4).toString('ascii')).toBe('PNG');
        expect(file.length).toBeLessThan(2000);
    });

    it('is listed as the render of the last Woodfall Temple floor, as a png', () => {
        const manifest = JSON.parse(
            fs.readFileSync(path.join(DIR, 'assets-manifest.json'), 'utf8'),
        );
        const game = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
        const layers: Array<{ id: string }> = game.locations.woodfall_temple.map.layers;
        const last = layers[layers.length - 1]?.id;
        expect(manifest.imageExt).toBe('png');
        expect(manifest.maps).toContain(last);
        expect(path.basename(DEMO_RENDER_FILE)).toBe(`${last}.png`);
    });

    it('says in the README that nothing in it is from a game', () => {
        const readme = fs.readFileSync(path.join(DIR, '..', 'README.md'), 'utf8');
        expect(readme).toMatch(/woodfall_temple-demo-7[\s\S]*no game art/);
    });
});
