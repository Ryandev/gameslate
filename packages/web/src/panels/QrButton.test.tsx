import type { PluginPreview } from '@gameslate/sdk';
import { act } from 'react';
import QRCode from 'qrcode';
import { describe, expect, it, vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { AddPlugin } from './PluginInstall.js';
import { planAddress, readQr, shrunkSize, type Pixels } from './qr.js';
import { NO_QR, NOT_AN_ADDRESS, UNREADABLE } from './QrButton.js';

/* a QR we make here, as pixels: 8 px a module with a 4-module quiet zone, black on white */
function qrPixels(text: string, invert = false): Pixels {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const px = 8;
    const width = (n + 8) * px;
    const data = new Uint8ClampedArray(width * width * 4);
    for (let y = 0; y < width; y++) {
        for (let x = 0; x < width; x++) {
            const mx = Math.floor(x / px) - 4;
            const my = Math.floor(y / px) - 4;
            const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx) === 1;
            const v = dark !== invert ? 0 : 255;
            data.set([v, v, v, 255], (y * width + x) * 4);
        }
    }
    return { data, width, height: width };
}
const blank = (): Pixels => ({
    data: new Uint8ClampedArray(200 * 200 * 4).fill(255),
    width: 200,
    height: 200,
});

const URL_TEXT = 'https://github.com/example/plugin/releases/latest/download/manifest.json';
const preview: PluginPreview = {
    id: 'p',
    url: URL_TEXT,
    name: 'P',
    version: '1.0.0',
    games: [],
    permissions: [],
    files: [],
    sha256: 'a'.repeat(64),
    kind: 'manifest',
    checksum: 'manifest',
    replaces: null,
    knownAs: null,
};
const api = (): PluginsApi => {
    const stub = vi.fn(() => Promise.reject(new Error('unexpected call')));
    return {
        preview: vi.fn((_url: string) => Promise.resolve(preview)),
        install: stub,
        update: stub,
        rollback: stub,
        remove: stub,
        setAutoUpdate: stub,
    } as unknown as PluginsApi;
};

/* chooses a photo in the hidden input, then lets the decode settle */
async function choose(container: HTMLElement) {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('no file input');
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 0));
    });
}
/* sets the field's value the way typing does */
function typeInto(input: HTMLInputElement | null, value: string) {
    if (!input) throw new Error('no field');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        descriptor?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const field = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[type="url"]');

function setup(pixels: (f: Blob) => Promise<Pixels>) {
    const a = api();
    const r = render(<AddPlugin api={a} pixels={pixels} />);
    return { a, r };
}

describe('the camera button beside Look up', () => {
    it('SETTINGS-80: a QR with an address fills the field, focuses Look up and fetches nothing', async () => {
        const p = () => Promise.resolve(qrPixels(URL_TEXT));
        const { a, r } = setup(p);
        const input = r.container.querySelector('input[type="file"]');
        expect(input?.getAttribute('capture')).toBe('environment');
        expect(input?.getAttribute('accept')).toBe('image/*');
        document.body.append(r.container); /* focus needs a document */
        await choose(r.container);
        expect(field(r.container)?.value).toBe(URL_TEXT);
        expect(document.activeElement).toBe(r.button('Look up'));
        expect(a.preview).not.toHaveBeenCalled();
        expect(r.container.querySelector('.plugin-preview')).toBeNull();
        r.container.remove();
    });

    it('SETTINGS-80: an inverted QR (light on dark) is read too', async () => {
        const p = () => Promise.resolve(qrPixels(URL_TEXT, true));
        const { r } = setup(p);
        await choose(r.container);
        expect(field(r.container)?.value).toBe(URL_TEXT);
    });

    it('SETTINGS-81: text that is not an address says so and leaves a typed address and its preview as they were', async () => {
        let photo = qrPixels('WIFI:S:home;P:secret;;');
        const p = () => Promise.resolve(photo);
        const { a, r } = setup(p);
        typeInto(field(r.container), 'https://typed.example/m.json');
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
        await choose(r.container);
        expect(r.text()).toContain(NOT_AN_ADDRESS);
        expect(field(r.container)?.value).toBe('https://typed.example/m.json');
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
        expect(a.preview).toHaveBeenCalledTimes(1);
        photo = blank();
    });

    it('SETTINGS-81: a photo without a QR says so', async () => {
        const p = () => Promise.resolve(blank());
        const { r } = setup(p);
        await choose(r.container);
        expect(r.text()).toContain(NO_QR);
        expect(field(r.container)?.value).toBe('');
    });

    it('SETTINGS-81: a photo the browser cannot decode says so, without its own text', async () => {
        const p = () => Promise.reject(new Error('InvalidStateError secret detail'));
        const { r } = setup(p);
        await choose(r.container);
        expect(r.text()).toContain(UNREADABLE);
        expect(r.text()).not.toContain('secret detail');
        expect(field(r.container)?.value).toBe('');
    });

    it('SETTINGS-81: only http(s) addresses within 2000 characters pass', () => {
        const long = (n: number) => `https://example.com/${'a'.repeat(n - 20)}`;
        expect(planAddress(` ${URL_TEXT}\n`)).toBe(URL_TEXT);
        expect(planAddress('http://example.com/m.json')).toBe('http://example.com/m.json');
        expect(planAddress(long(2000))).toBe(long(2000));
        expect(planAddress(long(2001))).toBeNull();
        for (const bad of [
            'javascript:alert(1)',
            'file:///etc/passwd',
            'mailto:a@b.c',
            'just words',
            '',
            'https://example.com/a\nb',
            'https://example.com/a\tb',
            'https://example.com/a\u007fb',
        ]) {
            expect(planAddress(bad)).toBeNull();
        }
    });

    it('SETTINGS-81: the field, the camera and Look up are locked while a photo is read', async () => {
        let release: (p: Pixels) => void = () => undefined;
        const slow = () => new Promise<Pixels>(resolve => (release = resolve));
        const { r } = setup(slow);
        document.body.append(r.container);
        const camera = () => r.container.querySelector<HTMLButtonElement>('.plugin-qr-btn');
        await choose(r.container);
        expect(field(r.container)?.disabled).toBe(true);
        expect(camera()?.disabled).toBe(true);
        expect(r.button('Look up')?.disabled).toBe(true);
        expect(r.text()).toContain('Working…');
        await act(async () => {
            release(qrPixels(URL_TEXT));
            await new Promise(res => setTimeout(res, 0));
        });
        expect(field(r.container)?.disabled).toBe(false);
        expect(camera()?.disabled).toBe(false);
        expect(document.activeElement).toBe(r.button('Look up'));
        r.container.remove();
    });

    it('SETTINGS-81: a photo chosen while a Look up runs is dropped, not decoded over it', async () => {
        let finish: (p: PluginPreview) => void = () => undefined;
        const a = api();
        a.preview = vi.fn(() => new Promise<PluginPreview>(resolve => (finish = resolve)));
        const read = vi.fn(() => Promise.resolve(qrPixels('https://other.example/m.json')));
        const r = render(<AddPlugin api={a} pixels={read} />);
        typeInto(field(r.container), URL_TEXT);
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        await choose(r.container);
        expect(read).not.toHaveBeenCalled();
        await act(async () => {
            finish(preview);
            await Promise.resolve();
        });
        expect(field(r.container)?.value).toBe(URL_TEXT);
    });

    it('SETTINGS-80: the player still presses Look up, which takes the scanned address', async () => {
        const p = () => Promise.resolve(qrPixels(URL_TEXT));
        const { a, r } = setup(p);
        await choose(r.container);
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        expect(a.preview).toHaveBeenCalledWith(URL_TEXT);
        expect(a.install).not.toHaveBeenCalled();
    });

    it("SETTINGS-82: the camera button is labelled and in the field's row (its 44 px size is held by tools/ui-check-qr.mjs)", () => {
        const { r } = setup(() => Promise.resolve(blank()));
        const btn = r.container.querySelector('.plugin-qr-btn');
        expect(btn?.getAttribute('aria-label')).toBe('Scan a QR code');
        expect(btn?.parentElement).toBe(field(r.container)?.parentElement);
    });

    it('SETTINGS-327: the camera button is words only, with no icon and no tooltip', () => {
        const { r } = setup(() => Promise.resolve(blank()));
        const btn = r.container.querySelector('.plugin-qr-btn');
        expect(btn?.textContent).toBe('Scan a QR code');
        expect(btn?.querySelector('svg, img')).toBeNull();
        expect(btn?.hasAttribute('title')).toBe(false);
    });

    it('SETTINGS-81: a decoder that throws on odd pixels says only the plain sentence', async () => {
        const odd: Pixels = { data: new Uint8ClampedArray(3), width: 5, height: 5 };
        const p = () => Promise.resolve(odd);
        const { r } = setup(p);
        await choose(r.container);
        expect(r.text()).toContain(UNREADABLE);
        expect(r.text()).not.toMatch(/Malformed|length|Uint8/i);
    });

    it('SETTINGS-81: a failed scan leaves an open preview as it was', async () => {
        let photo = qrPixels(URL_TEXT);
        const next = () => Promise.resolve(photo);
        const { r } = setup(next);
        await choose(r.container);
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
        photo = blank();
        await choose(r.container);
        expect(r.text()).toContain(NO_QR);
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
    });

    it('SETTINGS-83: a photo is decoded at 1600 px on its longest side, and no side under 1', () => {
        expect(shrunkSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
        expect(shrunkSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
        expect(shrunkSize(1000, 800)).toEqual({ width: 1000, height: 800 });
        expect(shrunkSize(1600, 1600)).toEqual({ width: 1600, height: 1600 });
        expect(shrunkSize(1, 10000)).toEqual({ width: 1, height: 1600 });
        expect(shrunkSize(1, 100000)).toEqual({ width: 1, height: 1600 });
        expect(shrunkSize(100000, 1)).toEqual({ width: 1600, height: 1 });
    });

    it('SETTINGS-83: the decoder reads the pixels it is given', async () => {
        const reading = await readQr(new Blob(['x']), () => Promise.resolve(qrPixels(URL_TEXT)));
        expect(reading).toEqual({ kind: 'text', text: URL_TEXT });
    });
});
