import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoIntro, INSTALL_URL, RELEASES_URL } from './DemoIntro.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function mount(film: boolean) {
    /* the intro asks for nothing: a fetch here is a failure */
    const fetchSpy = vi.fn(() => Promise.reject(new Error('the intro made a request')));
    vi.stubGlobal('fetch', fetchSpy);
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => {
        root.render(<DemoIntro film={film} />);
    });
    return { host, fetchSpy, unmount: () => act(() => root.unmount()) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the demo page intro', () => {
    it('DEMO-24: it links how to install GameSlate and the latest release', () => {
        const { host, unmount } = mount(false);
        const hrefs = [...host.querySelectorAll('a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual([INSTALL_URL, RELEASES_URL]);
        unmount();
    });

    it('DEMO-24: the hero video slot exists only when the build has a film, never autoplays or preloads, and the intro asks for no file to find out', () => {
        const without = mount(false);
        expect(without.host.querySelector('[data-testid=hero-video]')).toBeNull();
        without.unmount();
        const withFilm = mount(true);
        const video = withFilm.host.querySelector('video');
        expect(video?.getAttribute('src')).toBe('hero/hero.mp4');
        expect(video?.hasAttribute('autoplay')).toBe(false);
        expect(video?.getAttribute('preload')).toBe('none');
        expect(withFilm.fetchSpy).not.toHaveBeenCalled();
        withFilm.unmount();
    });
});
