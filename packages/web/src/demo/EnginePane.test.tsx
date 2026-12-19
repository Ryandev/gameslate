import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnginePane } from './EnginePane.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const info = { wasmSha256: 'a'.repeat(64), sourceOffer: 'engine/source/' };

async function mount(status: number) {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(info), { status }))),
    );
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
        root.render(<EnginePane />);
        /* the engine description is read, then the pane redraws */
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return { host, unmount: () => act(() => root.unmount()) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the engine pane', () => {
    it('DEMO-19: with no engine in the build the page says so and offers no frame', async () => {
        const { host, unmount } = await mount(404);
        expect(host.querySelector('iframe')).toBeNull();
        expect(host.textContent).toContain('not part of this build');
        unmount();
    });

    it('DEMO-12: the engine speed reads "no reading yet" until the engine reports', async () => {
        const { host, unmount } = await mount(200);
        expect(host.querySelector('[data-testid=tics]')?.textContent).toContain('no reading yet');
        unmount();
    });

    it('DEMO-14: a touch button presses its key in the engine frame, and releasing lets go', async () => {
        const { host, unmount } = await mount(200);
        const doc = host.querySelector('iframe')?.contentDocument;
        if (!doc) throw new Error('no engine frame');
        const seen: string[] = [];
        doc.addEventListener('keydown', e => seen.push(`down ${e.code}`));
        doc.addEventListener('keyup', e => seen.push(`up ${e.code}`));
        const fire = host.querySelector('[data-key=fire]');
        act(() => {
            fire?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
            fire?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
        });
        expect(seen).toEqual(['down ControlLeft', 'up ControlLeft']);
        unmount();
    });

    it('DEMO-10: the page links the Freedoom notice, the GPL-2 and the source offer', async () => {
        const { host, unmount } = await mount(404);
        const hrefs = [...host.querySelectorAll('a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual(
            expect.arrayContaining([
                'licences/COPYING-freedoom.txt',
                'licences/GPL-2.0.txt',
                'licences/SOURCE-OFFER.txt',
            ]),
        );
        unmount();
    });
});
