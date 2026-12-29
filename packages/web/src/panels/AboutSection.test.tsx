import { readFileSync } from 'node:fs';
import path from 'node:path';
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

    it("SETTINGS-20, SETTINGS-824: credits GameSlate's own licences, and lists each plugin as a link to its page with none of its credits", () => {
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
            <AboutSection plugins={[credited, plugin('doom', false), plugin('ps1', false)]} />,
        );
        const links = [...r.container.querySelectorAll('.about-credits a')].map(a => [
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
        const plugins = [...r.container.querySelectorAll('.about-plugins a')].map(a => [
            a.textContent,
            a.getAttribute('href'),
        ]);
        expect(plugins).toEqual([
            ['Plugin n64', '#settings/plugins/n64'],
            ['Plugin doom', '#settings/plugins/doom'],
            ['Plugin ps1', '#settings/plugins/ps1'],
        ]);
        expect(r.text()).not.toContain('Someone');
        expect(r.text()).not.toContain('zeldaret/oot');
        expect(r.container.querySelector('.plugin-credits-list')).toBeNull();
    });

    it('SETTINGS-824: the plugin links are the Settings lists’ own rows, a finger tall, not inline text', () => {
        const r = render(<AboutSection plugins={[plugin('n64', false), plugin('doom', false)]} />);
        const rows = [...r.container.querySelectorAll('.about-plugins li > a')];
        expect(rows).toHaveLength(2);
        for (const row of rows) {
            expect(row.classList.contains('settings-row')).toBe(true);
            expect(row.querySelector('.settings-row-title')).not.toBeNull();
        }
        expect(
            r.container.querySelector('.about-plugins ul')?.classList.contains('settings-list'),
        ).toBe(true);
        /* the About link rule would make them inline text: a rule for the row sets them back */
        const css = readFileSync(path.resolve(__dirname, 'settings-plugins.css'), 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
            .filter(([, sel]) => (sel ?? '').trim() === '.about-section a.settings-row')
            .map(m => m[2])
            .join('\n');
        expect(rule).toMatch(/display:\s*flex/);
        expect(rule).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/);
    });

    it('SETTINGS-824: the plugin list sits flush like the other Settings lists: no indent, no padding on its items, the row sets its own height', () => {
        const rules = (file: string) =>
            [
                ...readFileSync(path.resolve(__dirname, file), 'utf8')
                    .replace(/\/\*[\s\S]*?\*\//g, '')
                    .matchAll(/([^{}]+)\{([^}]*)\}/g),
            ]
                .filter(([, sel]) => /about-plugins/.test(sel ?? ''))
                .map(m => `${(m[1] ?? '').trim()} { ${m[2]} }`);
        /* a copy of the credits list's rules once put an 18 px indent and 12 px padding on the list
         * and its items (a row ~80 px tall, off the row edge) */
        expect(rules('../styles.css')).toEqual([]);
        for (const rule of rules('settings-plugins.css'))
            expect(rule).not.toMatch(/padding|min-height/);
    });

    it('SETTINGS-824: with no plugin installed About says so, in one plain line and no empty heading', () => {
        const r = render(<AboutSection plugins={[]} />);
        expect(r.container.querySelector('.about-plugins ul')).toBeNull();
        expect(r.container.querySelector('.about-plugins span')).toBeNull();
        expect(r.container.querySelector('.about-plugins-none')?.textContent).toBe(
            'No plugins are installed.',
        );
    });

    it('SETTINGS-824: before the plugins are known About says nothing of them', () => {
        const r = render(<AboutSection plugins={undefined} />);
        expect(r.container.querySelector('.about-plugins')).toBeNull();
    });
});
