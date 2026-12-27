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
        const r = render(<AboutSection plugins={[]} onThePc={false} />);
        expect(r.container.querySelectorAll('.settings-plate')).toHaveLength(1);
        const lines = [...r.container.querySelectorAll('.about-text > p')].map(c => c.textContent);
        expect(lines).toEqual([
            "GameSlate is a second screen for PC games: maps, items, missions and help, live from the game you're playing.",
            `Version ${CORE_VERSION}`,
            'Free and open source, with no warranty (GNU GPL, version 3 or later; plugins may carry any licence). If you paid for GameSlate, you were charged by someone else: ask them for a refund.',
            'Source, issues and plugins on GitHub',
            "Not made or endorsed by any game's publisher. Game names belong to their owners. Pictures are built on your PC from your own game files.",
        ]);
        expect(
            r.container.querySelector('a[href="https://github.com/Ryandev/gameslate"]'),
        ).not.toBeNull();
        /* both are files of the app's own build (tests/licences.test.ts) */
        for (const file of ['/LICENSE.txt', '/PLUGIN-EXCEPTION.txt'])
            expect(r.container.querySelector(`a[href="${file}"]`), file).not.toBeNull();
    });

    it("SETTINGS-20, SETTINGS-53: credits the fonts' licence, the app's packages, and each plugin's credits under its name", () => {
        const credited = plugin('n64', true, {
            author: 'Someone',
            credits: [
                {
                    name: 'zeldaret/oot',
                    for: 'symbol addresses',
                    url: 'https://github.com/zeldaret/oot',
                },
                { name: 'A TAS movie', for: 'routes' },
            ],
        });
        const r = render(
            <AboutSection
                plugins={[credited, plugin('doom', false), plugin('ps1', false, { author: 'Me' })]}
                onThePc={false}
            />,
        );
        const links = [...r.container.querySelectorAll('.about-credits a')].map(a => [
            a.textContent,
            a.getAttribute('href'),
        ]);
        expect(links).toEqual([
            ['Fonts: SIL Open Font License', '/fonts/OFL.txt'],
            ['Packages in the app: their licences', '/THIRD_PARTY_LICENSES.txt'],
            ['zeldaret/oot', 'https://github.com/zeldaret/oot'],
            ['Third-party notices', '/api/plugin-notices/n64'],
        ]);
        /* a plugin with nothing to credit gets no heading; the notices-only line is gone */
        const plugins = [...r.container.querySelectorAll('.about-plugin')].map(el => [
            el.querySelector('.about-plugin-name')?.textContent,
            el.querySelector('.credit-author')?.textContent,
            [...el.querySelectorAll('.credit')].map(c => c.textContent),
        ]);
        expect(plugins).toEqual([
            [
                'Plugin n64',
                'By Someone',
                ['zeldaret/oot github.comsymbol addresses', 'A TAS movieroutes'],
            ],
            ['Plugin ps1', 'By Me', []],
        ]);
        expect(r.text()).not.toContain('third-party notices');
    });
});
