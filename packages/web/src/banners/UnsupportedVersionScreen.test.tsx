import type { UnsupportedVersion } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { UnsupportedVersionScreen, unsupportedSentence } from './UnsupportedVersionScreen.js';

const SOH: UnsupportedVersion = {
    game: 'Ship of Harkinian',
    works: ['9.1.2'],
    supportUrl: 'https://github.com/Ryandev/gameslate-shipofharkinian/issues',
    buildId: '0cd3fd52dd8834afa2fee593e555cb3ea893fab2',
};

const screen = (version: UnsupportedVersion, onOpenSettings = vi.fn()) =>
    render(<UnsupportedVersionScreen version={version} onOpenSettings={onOpenSettings} />);

describe('the unsupported version screen', () => {
    it("SHELL-32: says in plain words which game was found and that this version isn't supported yet", () => {
        expect(unsupportedSentence(SOH)).toBe(
            "We found Ship of Harkinian, but this version isn't supported yet.",
        );
        expect(screen(SOH).container.querySelector('h2')?.textContent).toBe(
            "We found Ship of Harkinian, but this version isn't supported yet.",
        );
    });

    it('SHELL-32: a game the core has no name for is called a game GameSlate knows', () => {
        expect(unsupportedSentence({ ...SOH, game: null })).toBe(
            "We found a game GameSlate knows, but this version isn't supported yet.",
        );
    });

    it("SHELL-33: it is the page's own body, a main area with the sentence in it", () => {
        const main = screen(SOH).container.querySelector('main.fm-main');
        expect(main?.querySelector('h2')).not.toBeNull();
    });

    it('SHELL-34: lists the versions that work, and no line when the plugin lists none', () => {
        expect(screen({ ...SOH, works: ['9.1.2', '9.0.0'] }).text()).toContain(
            'Works with: 9.1.2, 9.0.0',
        );
        expect(screen({ ...SOH, works: [] }).text()).not.toContain('Works with');
    });

    it('names no version of the game found: it is never guessed', () => {
        const text = screen(SOH).text();
        expect(text).not.toMatch(/version \d|9\.3|found (version|v)/i);
    });

    it('SHELL-35: says what to do next, with a button to Settings and the support page link', () => {
        const open = vi.fn();
        const r = screen(SOH, open);
        expect(r.text()).toContain('Check Settings → Plugins for a newer plugin');
        r.click(r.button('Open Settings'));
        /* SETTINGS-158: the page the sentence names */
        expect(open).toHaveBeenCalledExactlyOnceWith('plugins');
        const link = r.container.querySelector('a');
        expect(link?.textContent).toBe('See the support page');
        expect(link?.getAttribute('href')).toBe(SOH.supportUrl);
    });

    it.each([
        [
            'Linux',
            'Where it works: choose the Linux version. In Steam, Properties, Compatibility, uncheck "Force the use of a specific Steam Play compatibility tool".',
        ],
        [
            'Windows',
            'Where it works: choose the Windows version. In Steam, Properties, Compatibility, tick "Force the use of a specific Steam Play compatibility tool" and pick one.',
        ],
    ] as const)('SHELL-72: says to choose the %s version, in fixed words', (system, line) => {
        const r = screen({ ...SOH, useVersion: system });
        expect(r.container.querySelector('.unsupported-version-where')?.textContent).toBe(line);
    });

    it('SHELL-72: says nothing of another version where the notice names none', () => {
        expect(screen(SOH).container.querySelector('.unsupported-version-where')).toBeNull();
        expect(screen(SOH).text()).not.toContain('Where it works');
    });

    it("SHELL-35: a plugin the core doesn't list has no link", () => {
        expect(screen({ ...SOH, supportUrl: null }).container.querySelector('a')).toBeNull();
    });

    it('SHELL-38: the link is the address alone, opened in a new tab with no referrer', () => {
        const link = screen(SOH).container.querySelector('a');
        expect(link?.getAttribute('href')).not.toMatch(/[?#]/);
        expect(link?.getAttribute('href')).not.toContain(SOH.buildId ?? 'no id');
        expect(link?.getAttribute('target')).toBe('_blank');
        expect(link?.getAttribute('rel')).toBe('noreferrer noopener');
    });

    it('SHELL-36: the build id is out of the sentence, under a problem-report label, as selectable text', () => {
        const r = screen(SOH);
        expect(r.container.querySelector('h2')?.textContent).not.toContain(SOH.buildId);
        const code = r.container.querySelector('code');
        expect(code?.textContent).toBe(SOH.buildId);
        expect(r.text()).toContain('For a problem report');
        expect(code?.closest('.unsupported-version-build')?.textContent).toContain(
            'For a problem report',
        );
    });

    it('SHELL-36: with no build id read, there is no report line', () => {
        const r = screen({ ...SOH, buildId: null });
        expect(r.text()).not.toContain('For a problem report');
        expect(r.container.querySelector('code')).toBeNull();
    });

    it('SHELL-39: markup in the words is shown as text, never as elements', () => {
        const r = screen({ ...SOH, game: '<img src=x onerror=alert(1)>' });
        expect(r.container.querySelector('img')).toBeNull();
        expect(r.container.querySelector('h2')?.textContent).toContain('<img src=x');
    });
});
