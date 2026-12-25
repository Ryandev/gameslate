import { describe, expect, it } from 'vitest';
import { FRAG_SHADER } from './mesh-gl.js';
import { GROUND_GAMMA, LIFT_GLSL, gammaFor, lightened, magFilterFor } from './mesh-look.js';

describe('MAP-216: the textured mesh is lighter than the game lights it', () => {
    it('MAP-216: a shadow or mid tone comes out brighter, black and white stay put, and the order of tones holds', () => {
        expect(lightened(0)).toBe(0);
        expect(lightened(1)).toBe(1);
        const tones = [0.05, 0.15, 0.3, 0.5, 0.75, 0.95];
        for (const t of tones) expect(lightened(t)).toBeGreaterThan(t);
        const lifted = tones.map(t => lightened(t));
        expect([...lifted].sort((a, b) => a - b)).toEqual(lifted);
        /* the dark half gains the most: the point of it is the shadows */
        expect(lightened(0.15) - 0.15).toBeGreaterThan(lightened(0.75) - 0.75);
        expect(GROUND_GAMMA).toBeLessThan(1);
    });

    it('MAP-216: the fragment shader applies that lift, to the colour and not to the opacity', () => {
        expect(FRAG_SHADER).toContain(LIFT_GLSL);
        expect(FRAG_SHADER).toContain('uniform float u_gamma;');
        expect(FRAG_SHADER).toContain('gl_FragColor = vec4(lit, alpha);');
        expect(FRAG_SHADER.indexOf(LIFT_GLSL)).toBeLessThan(FRAG_SHADER.indexOf('gl_FragColor'));
    });

    it('MAP-216: a mesh not lifted is left as it is: exponent 1, blended close up', () => {
        expect(gammaFor(false)).toBe(1);
        expect(lightened(0.3, false)).toBeCloseTo(0.3, 12);
        expect(gammaFor(true)).toBe(GROUND_GAMMA);
        expect(magFilterFor(false)).toBe('LINEAR');
    });

    it('MAP-216: close up a texel of a lifted mesh stays sharp (nearest)', () => {
        expect(magFilterFor(true)).toBe('NEAREST');
    });
});
