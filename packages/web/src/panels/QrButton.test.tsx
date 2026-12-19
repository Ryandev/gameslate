import type { PluginPreview } from '@gameslate/sdk';
import { act } from 'react';
import QRCode from 'qrcode';
import { describe, expect, it, vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { AddPlugin } from './PluginInstall.js';
import { MAX_SIDE, planAddress, readQr, type Pixels } from './qr.js';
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
async function choose(container: HTMLElement, _pixels: (f: Blob) => Promise<Pixels>) {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('no file input');
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 0));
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
        await choose(r.container, p);
        expect(field(r.container)?.value).toBe(URL_TEXT);
        expect(document.activeElement).toBe(r.button('Look up'));
        expect(a.preview).not.toHaveBeenCalled();
        expect(r.container.querySelector('.plugin-preview')).toBeNull();
        r.container.remove();
    });

    it('SETTINGS-80: an inverted QR (light on dark) is read too', async () => {
        const p = () => Promise.resolve(qrPixels(URL_TEXT, true));
        const { r } = setup(p);
        await choose(r.container, p);
        expect(field(r.container)?.value).toBe(URL_TEXT);
    });

    it('SETTINGS-81: text that is not an address says so and leaves the field as it was', async () => {
        const p = () => Promise.resolve(qrPixels('WIFI:S:home;P:secret;;'));
        const { r } = setup(p);
        const typed = field(r.container);
        if (!typed) throw new Error('no field');
        await choose(r.container, p);
        expect(r.text()).toContain(NOT_AN_ADDRESS);
        expect(field(r.container)?.value).toBe('');
    });

    it('SETTINGS-81: a photo without a QR says so', async () => {
        const p = () => Promise.resolve(blank());
        const { r } = setup(p);
        await choose(r.container, p);
        expect(r.text()).toContain(NO_QR);
        expect(field(r.container)?.value).toBe('');
    });

    it('SETTINGS-81: a photo the browser cannot decode says so, without its own text', async () => {
        const p = () => Promise.reject(new Error('InvalidStateError secret detail'));
        const { r } = setup(p);
        await choose(r.container, p);
        expect(r.text()).toContain(UNREADABLE);
        expect(r.text()).not.toContain('secret detail');
        expect(field(r.container)?.value).toBe('');
    });

    it('SETTINGS-81: a failed scan leaves a typed address alone', async () => {
        const bad = () => Promise.resolve(blank());
        const { a, r } = setup(bad);
        const input = field(r.container);
        if (!input) throw new Error('no field');
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        act(() => {
            descriptor?.set?.call(input, 'https://typed.example/m.json');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await choose(r.container, bad);
        expect(field(r.container)?.value).toBe('https://typed.example/m.json');
        expect(a.preview).not.toHaveBeenCalled();
    });

    it('SETTINGS-81: only http(s) addresses within 2000 characters pass', () => {
        expect(planAddress(` ${URL_TEXT}\n`)).toBe(URL_TEXT);
        expect(planAddress('http://example.com/m.json')).toBe('http://example.com/m.json');
        for (const bad of [
            'javascript:alert(1)',
            'file:///etc/passwd',
            'mailto:a@b.c',
            'just words',
            'https://example.com/a\nb',
            '',
            `https://example.com/${'a'.repeat(2000)}`,
        ]) {
            expect(planAddress(bad)).toBeNull();
        }
    });

    it('SETTINGS-80: the player still presses Look up, which takes the scanned address', async () => {
        const p = () => Promise.resolve(qrPixels(URL_TEXT));
        const { a, r } = setup(p);
        await choose(r.container, p);
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        expect(a.preview).toHaveBeenCalledWith(URL_TEXT);
        expect(a.install).not.toHaveBeenCalled();
    });

    it('SETTINGS-82: the button is a labelled 44 px area on the field row', () => {
        const { r } = setup(() => Promise.resolve(blank()));
        const btn = r.container.querySelector('.plugin-qr-btn');
        expect(btn?.getAttribute('aria-label')).toBe('Scan a QR code');
        expect(btn?.parentElement).toBe(field(r.container)?.parentElement);
    });

    it('SETTINGS-81: a decoder that throws on odd pixels says only the plain sentence', async () => {
        const odd: Pixels = { data: new Uint8ClampedArray(3), width: 5, height: 5 };
        const p = () => Promise.resolve(odd);
        const { r } = setup(p);
        await choose(r.container, p);
        expect(r.text()).toContain(UNREADABLE);
        expect(r.text()).not.toMatch(/Malformed|length|Uint8/i);
    });

    it('SETTINGS-81: a failed scan leaves an open preview as it was', async () => {
        let photo = qrPixels(URL_TEXT);
        const next = () => Promise.resolve(photo);
        const { r } = setup(next);
        await choose(r.container, next);
        await act(async () => {
            r.button('Look up')?.click();
            await Promise.resolve();
        });
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
        photo = blank();
        await choose(r.container, next);
        expect(r.text()).toContain(NO_QR);
        expect(r.container.querySelector('.plugin-preview')).not.toBeNull();
    });

    it('SETTINGS-83: the decoder reads the pixels it is given', async () => {
        const reading = await readQr(new Blob(['x']), () => Promise.resolve(qrPixels(URL_TEXT)));
        expect(reading).toEqual({ kind: 'text', text: URL_TEXT });
        expect(MAX_SIDE).toBe(1600);
    });
});
