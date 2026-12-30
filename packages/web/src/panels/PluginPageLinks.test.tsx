import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { PluginsPage } from './PluginsPage.js';

/* A plugin's page changes no permission and starts no build: it says what the plugin is and links
 * to each game's permissions (SETTINGS-590, SETTINGS-591). */

beforeEach(() => {
    window.location.hash = '#settings/plugins/idtech1';
});
afterEach(() => {
    window.location.hash = '';
});

const twoGames = () =>
    pluginView({
        installed: null,
        games: [
            {
                id: 'doom',
                title: 'Doom',
                sources: [{ label: 'Steam', folder: '~/Steam/doom', blocked: false }],
                unoffered: [],
                blocked: true,
                maps: { state: 'none' },
            },
            {
                id: 'doom2',
                title: 'Doom II',
                sources: [],
                unoffered: [],
                blocked: false,
                maps: { state: 'none' },
                found: { id: 'f1', folder: '~/Games/doom2', lines: [], places: [], asked: [] },
            },
        ],
    });

const page = (plugin = twoGames()) =>
    render(<PluginsPage api={pluginsApi({ plugins: [plugin] })} mayChange gameId={null} />);

describe('SETTINGS-590: a plugin’s page changes no permission and starts no build', () => {
    it('has no switch, and none of the old words for a permission or a build', () => {
        const r = page();
        expect(r.container.querySelector('[role="switch"], input[type="checkbox"]')).toBeNull();
        for (const word of [
            'Read the live game',
            'Build maps from your game files',
            'Block reading',
            'Allow reading',
            'Block folder',
            'Allow folder',
            'Review files',
            'Build maps',
            'Rebuild',
        ])
            expect(r.text()).not.toContain(word);
    });

    it('has no button for what a game may do, for any screen that may change things', () => {
        const r = page();
        const words = [...r.container.querySelectorAll('button')].map(b => b.textContent);
        /* what is left is the plugin's own: hiding a built-in one */
        expect(words).toEqual(['Hide (built in)']);
        expect(r.container.querySelector('.plugin-game, .plugin-source')).toBeNull();
    });

    it('still says its version, who made it, its games and what it may read', () => {
        const r = page(pluginView({ ...twoGames(), mayRead: ['Read Doom while it runs'] }));
        expect(r.text()).toContain('0.1.0');
        expect(r.text()).toContain('Ada Example');
        expect(r.text()).toContain('2 games');
        expect(r.text()).toContain('Read Doom while it runs');
    });
});

describe('SETTINGS-591: each game of the plugin is a link to its permissions', () => {
    it('gives one link a game, at #settings/permissions/<game id>', () => {
        const r = page();
        const links = [...r.container.querySelectorAll<HTMLAnchorElement>('a.plugin-game-link')];
        expect(
            links.map(a => [
                a.querySelector('.settings-row-title')?.textContent,
                a.getAttribute('href'),
            ]),
        ).toEqual([
            ['Doom', '#settings/permissions/doom'],
            ['Doom II', '#settings/permissions/doom2'],
        ]);
        expect(r.container.querySelectorAll('button.plugin-game-link')).toHaveLength(0);
    });
});
