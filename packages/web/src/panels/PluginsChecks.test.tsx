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

    it("SETTINGS-323: arriving while its game plays, the list is what shows, not the plugin's page", () => {
        window.location.hash = '#settings/plugins';
        const r = render(<PluginsPage api={api()} mayChange gameId="game-a" />);
        const view = read(r.container);
        expect(view).toEqual({
            kind: 'list',
            names: ['Blasphemous', 'GameCube', 'Sonic'],
        });
        expect(nextPluginsStep(view, 'GameCube')).toEqual({ step: 'row', index: 1 });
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
    it("keeps the same row element across a poll's new data", () => {
        const r = render(<PluginsPage api={api()} mayChange gameId={null} />);
        const row = r.container.querySelector('a.plugin-row');
        r.rerender(<PluginsPage api={api()} mayChange gameId={null} />);
        expect(r.container.querySelector('a.plugin-row')).toBe(row);
    });
});
