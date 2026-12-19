import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoIntro, INSTALL_URL, RELEASES_URL } from './DemoIntro.js';
import { hasHeroVideo } from './heroVideo.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

async function mount(status: number) {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(null, { status }))),
    );
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => {
        root.render(<DemoIntro />);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return { host, unmount: () => act(() => root.unmount()) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the demo page intro', () => {
    it('DEMO-24: it links how to install GameSlate and the latest release', async () => {
        const { host, unmount } = await mount(404);
        const hrefs = [...host.querySelectorAll('a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual([INSTALL_URL, RELEASES_URL]);
        unmount();
    });

    it('DEMO-24: the hero video slot exists only when the build has a film', async () => {
        const without = await mount(404);
        expect(without.host.querySelector('[data-testid=hero-video]')).toBeNull();
        without.unmount();
        const withFilm = await mount(200);
        const video = withFilm.host.querySelector('video');
        expect(video?.getAttribute('src')).toBe('hero/hero.mp4');
        expect(video?.hasAttribute('autoplay')).toBe(false);
        withFilm.unmount();
    });

    it('DEMO-24: a failed read of the film is no slot, not a broken one', async () => {
        const down: typeof fetch = () => Promise.reject(new Error('offline'));
        expect(await hasHeroVideo(down)).toBe(false);
    });
});
