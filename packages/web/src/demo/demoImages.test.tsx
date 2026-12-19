import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installDemoImages } from './demoImages.js';

const origin = window.location.origin;
const routes = {
    '/local-assets/doom/maps/a.svg': { status: 200, contentType: 'image/svg+xml', body: '<svg/>' },
};

const missing = vi.fn();

describe('the demo page images', () => {
    beforeAll(() => {
        URL.createObjectURL = vi.fn(() => 'blob:demo-1');
        installDemoImages(routes, origin, missing);
    });

    it('DEMO-17: an image of a snapshot path loads from its own bytes, not the network', () => {
        const img = document.createElement('img');
        img.src = '/local-assets/doom/maps/a.svg?r=1';
        expect(img.getAttribute('src')).toBe('blob:demo-1');
        const viaAttribute = document.createElement('img');
        viaAttribute.setAttribute('src', '/local-assets/doom/maps/a.svg');
        expect(viaAttribute.getAttribute('src')).toBe('blob:demo-1');
    });

    it("DEMO-17: the page's own pictures are left alone", () => {
        const img = document.createElement('img');
        img.src = '/assets/logo.png';
        expect(img.getAttribute('src')).toBe('/assets/logo.png');
    });

    it('DEMO-17: an image the snapshot lacks is reported, and stays a broken picture', () => {
        const img = document.createElement('img');
        img.src = '/local-assets/doom/icons/x.png';
        expect(missing).toHaveBeenCalledWith('/local-assets/doom/icons/x.png');
        expect(img.getAttribute('src')).toBe('/local-assets/doom/icons/x.png');
    });
});
