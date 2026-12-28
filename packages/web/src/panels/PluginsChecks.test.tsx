import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextPluginsStep, readPluginsView } from '../../../../tools/ui-check-nav.mjs';
import { knownPlugin, pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { PluginsPage } from './PluginsPage.js';
import { SettingsBreadcrumbs } from './SettingsBreadcrumbs.js';

/* The real-browser checks (tools/ui-check-nav.mjs) find a plugin's row and page by what they read
 * of Settings → Plugins. Here that reading runs on the components' own markup, so a selector that
 * the app doesn't have fails in vitest and not on the demo machine. */

beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

const blasphemous = pluginView({ id: 'blasphemous', name: 'Blasphemous' });
const other = pluginView({ id: 'gc', name: 'GameCube', games: [] });
const api = () => pluginsApi({ plugins: [blasphemous, other], known: [knownPlugin()] });

const read = (root: ParentNode) => readPluginsView(root);

describe("the checks' reading of Settings → Plugins", () => {
    it('reads the list as the names of its rows, installed and known', () => {
        const r = render(<PluginsPage api={api()} mayChange gameId={null} />);
        expect(read(r.container)).toEqual({
            kind: 'list',
            names: ['Blasphemous', 'GameCube', 'Sonic'],
        });
    });

    it("reads a plugin's page by its title", () => {
        window.location.hash = '#settings/plugins/blasphemous';
        const r = render(<PluginsPage api={api()} mayChange gameId={null} />);
        expect(read(r.container)).toEqual({ kind: 'page', title: 'Blasphemous' });
    });

    it("SETTINGS-323: arriving while its game plays, the plugin's page is what shows, not the list", () => {
        window.location.hash = '#settings/plugins';
        const r = render(<PluginsPage api={api()} mayChange gameId="game-a" />);
        const view = read(r.container);
        expect(view).toEqual({ kind: 'page', title: 'Blasphemous' });
        expect(nextPluginsStep(view, 'GameCube')).toEqual({ step: 'back' });
    });

    it('reads nothing while the list has not arrived', () => {
        const r = render(<PluginsPage api={{ ...api(), data: null }} mayChange gameId={null} />);
        expect(read(r.container)).toEqual({ kind: 'none' });
    });

    it("finds a plugin's row from the list it reads", () => {
        const r = render(<PluginsPage api={api()} mayChange gameId={null} />);
        expect(nextPluginsStep(read(r.container), 'GameCube')).toEqual({ step: 'row', index: 1 });
    });

    it("the crumb the checks press back with is the page's 'Plugins' link", () => {
        const r = render(
            <SettingsBreadcrumbs
                steps={[
                    { label: 'Settings', href: '#settings', onGo: () => undefined },
                    { label: 'Plugins', href: '#settings/plugins', onGo: () => undefined },
                    {
                        label: 'Blasphemous',
                        href: '#settings/plugins/blasphemous',
                        onGo: () => undefined,
                    },
                ]}
            />,
        );
        const crumb = [...r.container.querySelectorAll('.settings-crumbs a')].find(a =>
            a.textContent?.includes('Plugins'),
        );
        expect(crumb).toBeDefined();
    });
});

describe('the list a check taps a row of stays', () => {
    it("SETTINGS-323: is never drawn for a moment when the playing game's plugin page is about to replace it", () => {
        window.location.hash = '#settings/plugins';
        const seen: number[] = [];
        let box: HTMLDivElement | null = null;
        const keep = (el: HTMLDivElement | null) => {
            box = el ?? box;
        };
        const ui = (next: ReturnType<typeof api>, loaded: boolean) => (
            <div ref={keep}>
                <Profiler
                    id="plugins"
                    onRender={() =>
                        seen.push(
                            box?.querySelector('.plugin-page')
                                ? 0
                                : (box?.querySelectorAll('a.plugin-row').length ?? 0),
                        )
                    }
                >
                    <PluginsPage
                        api={loaded ? next : { ...next, data: null }}
                        mayChange
                        gameId="game-a"
                    />
                </Profiler>
            </div>
        );
        const r = render(ui(api(), false));
        r.rerender(ui(api(), true));
        expect(seen.length).toBeGreaterThan(1);
        expect(Math.max(...seen)).toBe(0);
        expect(window.location.hash).toBe('#settings/plugins/blasphemous');
    });

    it("keeps the same row element across a poll's new data", () => {
        const r = render(<PluginsPage api={api()} mayChange gameId={null} />);
        const row = r.container.querySelector('a.plugin-row');
        r.rerender(<PluginsPage api={api()} mayChange gameId={null} />);
        expect(r.container.querySelector('a.plugin-row')).toBe(row);
    });
});
