import { describe, expect, it } from 'vitest';
import { FRAG_SHADER } from './mesh-gl.js';
import { ATLAS_FILTERS, GROUND_GAMMA, LIFT_GLSL, lightened } from './mesh-look.js';

describe('MAP-216: the textured mesh is lighter than the game lights it', () => {
    it('MAP-216: a shadow or mid tone comes out brighter, black and white stay put, and the order of tones holds', () => {
        expect(lightened(0)).toBe(0);
        expect(lightened(1)).toBe(1);
        const tones = [0.05, 0.15, 0.3, 0.5, 0.75, 0.95];
        for (const t of tones) expect(lightened(t)).toBeGreaterThan(t);
        const lifted = tones.map(lightened);
        expect([...lifted].sort((a, b) => a - b)).toEqual(lifted);
        /* the dark half gains the most: the point of it is the shadows */
        expect(lightened(0.15) - 0.15).toBeGreaterThan(lightened(0.75) - 0.75);
        expect(GROUND_GAMMA).toBeLessThan(1);
    });

    it('MAP-216: the fragment shader applies that lift, to the colour and not to the opacity', () => {
        expect(FRAG_SHADER).toContain(LIFT_GLSL);
        expect(LIFT_GLSL).toContain(`vec3(${GROUND_GAMMA.toFixed(2)})`);
        expect(FRAG_SHADER).toContain('gl_FragColor = vec4(lit, alpha);');
        expect(FRAG_SHADER.indexOf(LIFT_GLSL)).toBeLessThan(FRAG_SHADER.indexOf('gl_FragColor'));
    });

    it('MAP-216: close up a texel stays sharp (nearest), zoomed out it is blended', () => {
        expect(ATLAS_FILTERS).toEqual({ mag: 'NEAREST', min: 'LINEAR' });
    });
});
