import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoFooter } from './DemoFooter.js';
import { ABOUT_URL, DemoIntro, INSTALL_URL, RELEASES_URL } from './DemoIntro.js';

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
    it('DEMO-24: it links how to install GameSlate and the latest release (in the footer)', () => {
        const { host, unmount } = mount(false);
        const hrefs = [...host.querySelectorAll('a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual([ABOUT_URL, ABOUT_URL, INSTALL_URL]);
        const foot = document.createElement('div');
        const root = createRoot(foot);
        act(() => root.render(<DemoFooter />));
        expect([...foot.querySelectorAll('a')].map(a => a.getAttribute('href'))).toContain(
            RELEASES_URL,
        );
        act(() => root.unmount());
        unmount();
    });

    it('DEMO-26: a short header says what the page shows, with no steps or second call to scroll for', () => {
        const { host, unmount } = mount(false);
        expect(host.querySelector('h1')?.textContent).toBe(
            'Play the game, watch the app follow it',
        );
        expect(host.textContent).toMatch(/GameSlate app/);
        expect(host.querySelector('ol, ul')).toBeNull();
        expect(host.querySelectorAll('a')).toHaveLength(3);
        unmount();
    });

    it('SITE-01: the header links back to the front page, the folder above the demo', () => {
        const { host, unmount } = mount(false);
        const about = [...host.querySelectorAll('a')].find(
            a => a.textContent === 'About GameSlate',
        );
        expect(about?.getAttribute('href')).toBe('../');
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
