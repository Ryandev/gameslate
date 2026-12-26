import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isTurnedOrTilted } from '../hooks/useMapView.js';
import { baseMapKind } from './base-map-kind.js';
import {
    hybridLinesOn,
    meshLifted,
    modeShown,
    modesFor,
    viewportClass,
    withMapMode,
    type MapMode,
} from './map-mode.js';

const doom = { hasMeshLayer: true, renderedMapUrl: null };

describe('MAP-216: the lift is for a flat textured mesh with no picture of its own, in Render and Hybrid', () => {
    it.each([
        ['render', true],
        ['hybrid', true],
        ['outline', false],
    ] as const)(
        'MAP-216: Doom-like mesh in %s: %s (tilted Outline is left as it is)',
        (mode, lifted) => {
            expect(meshLifted({ ...doom, mode })).toBe(lifted);
        },
    );

    it('MAP-216: a pack that paints its own pictures, and a floor with no mesh, are never lifted', () => {
        for (const mode of ['render', 'outline', 'hybrid'] as const) {
            expect(meshLifted({ hasMeshLayer: true, renderedMapUrl: '/maps/f.webp', mode })).toBe(
                false,
            );
            expect(meshLifted({ hasMeshLayer: false, renderedMapUrl: null, mode })).toBe(false);
        }
    });
});

describe('MAP-212: the pick is written for an older app too', () => {
    it.each(['render', 'hybrid', 'outline'] as MapMode[])('MAP-212: %s', mode => {
        const saved = withMapMode({ showSecrets: true }, mode);
        expect(saved).toMatchObject({ showSecrets: true, mapMode: mode });
        expect(saved.preferRenderedMaps).toBe(mode !== 'outline');
    });
});

describe('MAP-215: the lines and the mesh agree on what is flat', () => {
    it.each([
        [89.3, 0, true],
        [89.1, 0, false],
        [90, 0.5, true],
        [90, 0.7, false],
    ])(
        'pitch %s, yaw %s: lines %s, and the mesh is the view exactly when they are not',
        (pitchDeg, yawDeg, lines) => {
            const tilted = isTurnedOrTilted({ pitchDeg, yawDeg });
            expect(hybridLinesOn('hybrid', tilted)).toBe(lines);
            const kind = baseMapKind({
                hasMesh: true,
                tilted,
                showRendered: true,
                pitchDeg,
                hasRenderedUrl: true,
                hasVector: true,
            });
            expect(kind).toBe(lines ? 'rendered' : 'mesh');
        },
    );
});

describe('MAP-218: a level with a picture and no outline data offers no Outline or Hybrid', () => {
    it('MAP-218: the modes a level has', () => {
        expect(modesFor(true, 'lines')).toEqual(['render', 'outline', 'hybrid']);
        expect(modesFor(true, 'absent')).toEqual(['render']);
        expect(modesFor(true, 'loading')).toEqual(['render', 'outline', 'hybrid']);
        expect(modesFor(true, 'fills')).toEqual(['render', 'outline']);
        expect(modesFor(false, 'lines')).toEqual([]);
        expect(modesFor(false, 'absent')).toEqual([]);
    });

    it('MAP-218: a saved Outline or Hybrid shows Render where the level has only Render', () => {
        expect(modeShown(modesFor(true, 'absent'), 'hybrid')).toBe('render');
        expect(modeShown(modesFor(true, 'absent'), 'outline')).toBe('render');
    });
});

describe('MAP-219: a dark halo on what stands over a picture', () => {
    it('MAP-219: the viewport says so in Render and Hybrid, never in Outline or with no picture', () => {
        const all = modesFor(true, 'lines');
        expect(viewportClass('render', all)).toContain('is-over-picture');
        expect(viewportClass('hybrid', all)).toContain('is-over-picture');
        expect(viewportClass('outline', all)).not.toContain('is-over-picture');
        expect(viewportClass('outline', [])).not.toContain('is-over-picture');
    });

    it('MAP-219: the stylesheet gives the dots, arrow, pins and health bars the one edge colour the lines use', () => {
        const css = readFileSync('packages/web/src/styles.css', 'utf8');
        const rules = [...css.matchAll(/\.map-viewport\.is-over-picture([^{]*)\{([^}]*)\}/g)];
        const reads = (sel: string) => rules.filter(r => r[1]?.includes(sel)).map(r => r[2]);
        for (const sel of ['.landmark-dot', '.player-pin', '.partner-mark'])
            expect(reads(sel).join(), sel).toContain('drop-shadow(0 0 1px var(--hybrid-edge))');
        expect(reads('.enemy-health').join()).toContain('var(--hybrid-edge)');
        expect(css).toMatch(/\.map-viewport\s*\{[^}]*--hybrid-edge:/);
    });
});
