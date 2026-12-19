import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installDemoImages } from './demoImages.js';

const origin = window.location.origin;
const routes = {
    '/local-assets/doom/maps/a.svg': { status: 200, contentType: 'image/svg+xml', body: '<svg/>' },
    '/local-assets/doom/maps/b.svg': { status: 200, contentType: 'image/svg+xml', body: '<b/>' },
};

const missing = vi.fn();
const made: Blob[] = [];

describe('the demo page images', () => {
    beforeAll(() => {
        URL.createObjectURL = vi.fn((blob: Blob) => {
            made.push(blob);
            return `blob:demo-${made.length}`;
        });
        installDemoImages(routes, origin, missing);
    });

    it('DEMO-17: an image of a snapshot path loads from its own bytes, not the network', () => {
        const img = document.createElement('img');
        img.src = '/local-assets/doom/maps/a.svg?r=1';
        const first = img.getAttribute('src');
        expect(first).toMatch(/^blob:demo-/);
        const viaAttribute = document.createElement('img');
        viaAttribute.setAttribute('src', '/local-assets/doom/maps/a.svg');
        expect(viaAttribute.getAttribute('src')).toBe(first);
    });

    it("DEMO-17: the blob holds the snapshot's own bytes and type, and two paths get two addresses", async () => {
        const a = document.createElement('img');
        a.src = '/local-assets/doom/maps/a.svg';
        const b = document.createElement('img');
        b.src = '/local-assets/doom/maps/b.svg';
        expect(a.getAttribute('src')).not.toBe(b.getAttribute('src'));
        const blobOf = (url: string | null) =>
            made[Number((url ?? '').replace('blob:demo-', '')) - 1];
        const read = (blob: Blob | undefined) =>
            new Promise<string | undefined>(resolve => {
                if (!blob) return resolve(undefined);
                const reader = new FileReader();
                reader.onload = () =>
                    resolve(typeof reader.result === 'string' ? reader.result : undefined);
                reader.readAsText(blob);
            });
        const blobA = blobOf(a.getAttribute('src'));
        expect(blobA?.type).toBe('image/svg+xml');
        expect(await read(blobA)).toBe('<svg/>');
        expect(await read(blobOf(b.getAttribute('src')))).toBe('<b/>');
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
