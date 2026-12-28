import type { PluginView } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { CORE_VERSION } from '../connection/version.js';
import { AboutSection } from './AboutSection.js';

const plugin = (id: string, notices: boolean, over: Partial<PluginView> = {}): PluginView => ({
    id,
    name: `Plugin ${id}`,
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices,
    author: null,
    credits: [],
    ...over,
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    mayRead: [],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [],
});

describe('Settings → About', () => {
    it('SETTINGS-20: says in one block of text what GameSlate is, its version, that it is free, where its source is, and who owns the games', () => {
        const r = render(<AboutSection plugins={[]} />);
        expect(r.container.querySelectorAll('.settings-plate')).toHaveLength(1);
        const lines = [...r.container.querySelectorAll('.about-text > p')].map(c => c.textContent);
        expect(lines).toEqual([
            "GameSlate is a second screen for PC games: maps, items, missions and help, live from the game you're playing.",
            `Version ${CORE_VERSION}`,
            'Free and open source, with no warranty. If you paid for GameSlate, you were charged by someone else: ask them for a refund.',
            'Source, issues and plugins on GitHub',
            "Not made or endorsed by any game's publisher. Game names belong to their owners. Pictures are built on your PC from your own game files.",
        ]);
        expect(
            r.container.querySelector('a[href="https://github.com/Ryandev/gameslate"]'),
        ).not.toBeNull();
    });

    it("SETTINGS-20: credits GameSlate's own licence, the plugins' exception, the fonts and the app's packages", () => {
        const r = render(<AboutSection plugins={[]} />);
        const links = [...r.container.querySelectorAll('.about-credits > ul a')].map(a => [
            a.textContent,
            a.getAttribute('href'),
        ]);
        expect(links).toEqual([
            /* both are files of the app's own build (tests/licences.test.ts) */
            ['GameSlate: GNU GPL, version 3 or later', '/LICENSE.txt'],
            ['Plugins may carry any licence', '/PLUGIN-EXCEPTION.txt'],
            ['Fonts: SIL Open Font License', '/fonts/OFL.txt'],
            ['Packages in the app: their licences', '/THIRD_PARTY_LICENSES.txt'],
        ]);
    });

    it("SETTINGS-574: holds none of a plugin's credit lines, only a link per credited plugin to its page", () => {
        const credited = plugin('n64', true, {
            author: 'Someone',
            credits: [
                {
                    name: 'zeldaret/oot',
                    for: 'symbol addresses',
                    url: 'https://github.com/zeldaret/oot',
                },
            ],
        });
        const r = render(
            <AboutSection
                plugins={[credited, plugin('doom', false), plugin('ps1', false, { author: 'Me' })]}
            />,
        );
        const links = [...r.container.querySelectorAll('.about-plugin-links a')].map(a => [
            a.textContent,
            a.getAttribute('href'),
        ]);
        /* a plugin that lists nothing to credit gets no link */
        expect(links).toEqual([
            ['Plugin n64', '#settings/plugins/n64'],
            ['Plugin ps1', '#settings/plugins/ps1'],
        ]);
        for (const line of ['Someone', 'zeldaret/oot', 'symbol addresses', 'Third-party notices'])
            expect(r.text()).not.toContain(line);
        expect(r.container.querySelector('.plugin-credits-list')).toBeNull();
        expect(r.container.querySelector('a[href^="/api/plugin-notices"]')).toBeNull();
    });

    it('SETTINGS-571: holds no Problems block and no report button', () => {
        const r = render(<AboutSection plugins={[]} />);
        expect(r.container.querySelector('.about-problems')).toBeNull();
        expect(r.text()).not.toContain('Report a problem');
    });
});
