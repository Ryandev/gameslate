import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installedInfo, knownPlugin, pluginsApi, pluginView, SHA } from '../testing/plugins.js';
import { consentState, prompt } from '../testing/consent.js';
import { render } from '../testing/render.js';
import { PluginsPage } from './PluginsPage.js';

/* Back or a link: jsdom says the change a tick later, as a browser does */
const at = async (hash: string) => {
    await act(async () => {
        window.location.hash = hash;
        await new Promise(done => setTimeout(done, 0));
    });
};
beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

const other = pluginView({
    id: 'gc',
    name: 'GameCube',
    version: '2.0.0',
    author: null,
    installed: null,
    games: [],
    mayRead: [],
});

function page(api = pluginsApi({ plugins: [pluginView(), other], known: [knownPlugin()] })) {
    const r = render(<PluginsPage api={api} mayChange gameId={null} />);
    return { api, ...r };
}
const rowOf = (r: ReturnType<typeof render>, name: string) =>
    [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
        a.textContent?.includes(name),
    );

describe('SETTINGS-310: the installed plugins, one row each', () => {
    it('says how many, and each name, author, version and state as a mark and a word', () => {
        const r = page();
        expect(r.text()).toContain('2 installed');
        const row = rowOf(r, 'idTech 1');
        expect(row?.textContent).toContain('Ada Example');
        expect(row?.textContent).toContain('0.1.0');
        expect(row?.textContent).toContain('● Up to date');
        expect(row?.querySelector('[aria-hidden="true"]')?.textContent).toContain('●');
    });

    it('says "Author not given" where the manifest names none', () => {
        const r = page();
        expect(rowOf(r, 'GameCube')?.textContent).toContain('Author not given');
        expect(rowOf(r, 'GameCube')?.textContent).toContain('Built in');
    });

    it('opens a plugin by one tap, at its own address', () => {
        const r = page();
        r.click(rowOf(r, 'idTech 1'));
        expect(window.location.hash).toBe('#settings/plugins/idtech1');
        expect(r.text()).toContain('Version');
        expect(r.container.querySelector('.plugin-page')).not.toBeNull();
    });

    it('leaves nothing out of the count when none is installed', () => {
        const r = page(pluginsApi({ plugins: [] }));
        expect(r.text()).toContain('No plugins installed.');
    });

    it('SETTINGS-177: says every plugin reads as off while plugins.json is damaged, and nothing when it is not', () => {
        const why =
            "Your plugin switches can't be read, so every plugin is off. Fix or remove plugins.json in Mabel's config folder.";
        const r = page(pluginsApi({ switchesProblem: why }));
        expect(r.text()).toContain(why);
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(why);
        expect(page(pluginsApi({})).text()).not.toContain('plugins.json');
    });
});

describe('SETTINGS-322: the plugin of the game being played comes first, marked Playing', () => {
    const alpha = pluginView({ id: 'alpha', name: 'Alpha', games: [], mayRead: [] });
    const listed = () => pluginsApi({ plugins: [alpha, other, pluginView()] });
    const names = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('a.settings-row .settings-row-title')].map(
            n => n.textContent,
        );

    it('lists it first and the rest by name, with a mark and the word Playing on its row only', () => {
        const r = render(<PluginsPage api={listed()} mayChange gameId="game-a" />);
        expect(names(r)).toEqual(['idTech 1', 'Alpha', 'GameCube']);
        const row = rowOf(r, 'idTech 1');
        const tag = row?.querySelector('.plugin-playing');
        expect(tag?.textContent).toBe('▶ Playing');
        expect(tag?.querySelector('[aria-hidden="true"]')?.textContent).toContain('▶');
        expect(r.container.querySelectorAll('.plugin-playing')).toHaveLength(1);
    });

    it('lists by name and marks nothing when no game is played', () => {
        const r = render(<PluginsPage api={listed()} mayChange gameId={null} />);
        expect(names(r)).toEqual(['Alpha', 'GameCube', 'idTech 1']);
        expect(r.container.querySelector('.plugin-playing')).toBeNull();
    });

    it('says Playing on its page too', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = render(<PluginsPage api={listed()} mayChange gameId="game-a" />);
        expect(r.container.querySelector('.plugin-page .plugin-playing')?.textContent).toBe(
            '▶ Playing',
        );
    });
});

describe('SETTINGS-593: the list keeps no Reading now and no Never read', () => {
    it('draws neither', () => {
        const r = render(<PluginsPage api={pluginsApi({ reading: [] })} mayChange gameId={null} />);
        expect(r.text()).not.toContain('Reading now');
        expect(r.container.querySelector('.never-read, .reading-now')).toBeNull();
    });
});

describe('SETTINGS-323: arriving from the game shows the list, and opens nothing', () => {
    const base = () => pluginsApi({ plugins: [pluginView(), other] });

    it('stays on the list while a game is played, with its plugin first and marked', () => {
        window.location.hash = '#settings/plugins';
        const before = window.history.length;
        const r = render(<PluginsPage api={base()} mayChange gameId="game-a" />);
        expect(window.location.hash).toBe('#settings/plugins');
        expect(window.history.length).toBe(before);
        expect(r.container.querySelector('.plugin-page')).toBeNull();
        expect(r.text()).toContain('2 installed');
        expect(r.container.querySelectorAll('a.plugin-row .plugin-playing')).toHaveLength(1);
    });

    it('stays on the list when it arrives after the page, and leaves a plugin the address names alone', () => {
        window.location.hash = '#settings/plugins';
        const loading = render(
            <PluginsPage api={{ ...base(), data: null }} mayChange gameId="game-a" />,
        );
        loading.rerender(<PluginsPage api={base()} mayChange gameId="game-a" />);
        expect(window.location.hash).toBe('#settings/plugins');
        loading.unmount();
        window.location.hash = '#settings/plugins/gc';
        render(<PluginsPage api={base()} mayChange gameId="game-a" />);
        expect(window.location.hash).toBe('#settings/plugins/gc');
    });
});

describe('SETTINGS-311: the plugins that are not installed', () => {
    it('lists the known plugins under Not installed, with their games and version', () => {
        const r = page();
        expect(r.text()).toContain('Not installed');
        const row = rowOf(r, 'Sonic');
        expect(row?.textContent).toContain('0.3.0');
        expect(row?.textContent).toContain('Sonic the Hedgehog');
        /* no author is sent for a plugin that isn't installed: none is invented */
        expect(row?.textContent).not.toContain('Author not given');
    });

    it('draws no Not installed heading when the index has none', () => {
        const r = page(pluginsApi({ known: [] }));
        expect(r.text()).not.toContain('Not installed');
    });

    it('fetches nothing until Install is pressed and what it may read is shown', () => {
        const r = page();
        r.click(rowOf(r, 'Sonic'));
        expect(window.location.hash).toBe('#settings/plugins/sonic');
        expect(r.api.installKnown).not.toHaveBeenCalled();
        r.click(r.button('Install'));
        expect(r.api.installKnown).not.toHaveBeenCalled();
        expect(r.text()).toContain('Read Sonic while it runs');
    });
});

describe('SETTINGS-326: a plugin that is not installed says so as a mark and a word', () => {
    it('draws the mark apart from the word, like an installed plugin does', () => {
        window.location.hash = '#settings/plugins/sonic';
        const r = page();
        const state = r.container.querySelector('.plugin-page-state');
        expect(state?.textContent).toBe('○ Not installed');
        expect(state?.querySelector('[aria-hidden="true"]')?.textContent).toContain('○');
    });
});

describe('SETTINGS-318: installing a known plugin asks first, on its page', () => {
    it('installs the zip the index named, once confirmed, and Cancel goes back to the page', async () => {
        const r = page();
        r.click(rowOf(r, 'Sonic'));
        r.click(r.button('Install'));
        r.click(r.button('Cancel'));
        expect(r.api.installKnown).not.toHaveBeenCalled();
        r.click(r.button('Install'));
        await act(async () => {
            r.button('Install Sonic')?.click();
            await Promise.resolve();
        });
        expect(r.api.installKnown).toHaveBeenCalledWith('sonic', SHA);
    });

    it('is solid red for Install and outlined for Cancel', () => {
        const r = page();
        r.click(rowOf(r, 'Sonic'));
        r.click(r.button('Install'));
        expect(r.button('Install Sonic')?.className).toContain('settings-btn-next');
        expect(r.button('Cancel')?.className).toContain('settings-btn-plain');
    });

    it('shows a refusal at the plugin, and offers no Install for one that is blocked', async () => {
        const r = page(
            pluginsApi(
                { plugins: [], known: [knownPlugin()] },
                {
                    installKnown: () => Promise.reject(new Error('the zip changed')),
                },
            ),
        );
        r.click(rowOf(r, 'Sonic'));
        r.click(r.button('Install'));
        await act(async () => {
            r.button('Install Sonic')?.click();
            await Promise.resolve();
        });
        expect(r.text()).toContain('the zip changed');
        window.location.hash = '';
        const b = page(
            pluginsApi({
                plugins: [],
                known: [knownPlugin({ blocked: 'needs a newer Mabel' })],
            }),
        );
        b.click(rowOf(b, 'Sonic'));
        expect(b.text()).toContain('needs a newer Mabel');
        expect(b.button('Install')).toBeUndefined();
    });
});

describe('SETTINGS-313: a plugin page has an address, matched against the PC list', () => {
    it('opens at a listed plugin when the address names one', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = page();
        expect(r.text()).toContain('Version');
        expect(r.text()).not.toContain('2 installed');
    });

    it('shows the list for an id the PC does not list', () => {
        window.location.hash = '#settings/plugins/nope';
        const r = page();
        expect(r.text()).toContain('2 installed');
    });

    it('says Loading while the PC has not answered, and leaves the address alone', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = render(
            <PluginsPage api={{ ...pluginsApi(), data: null }} mayChange gameId={null} />,
        );
        expect(r.text()).toContain('Loading');
        expect(window.location.hash).toBe('#settings/plugins/idtech1');
    });

    it('follows Back and Forward: the address is the place', async () => {
        const r = page();
        r.click(rowOf(r, 'idTech 1'));
        expect(r.text()).toContain('Version');
        await at('#settings/plugins');
        expect(r.text()).toContain('2 installed');
    });

    it('returns to the same place in the list', async () => {
        const wrap = document.createElement('div');
        wrap.className = 'settings-page';
        Object.defineProperty(wrap, 'scrollTop', { value: 321, writable: true });
        const r = page();
        wrap.append(r.container);
        r.click(rowOf(r, 'idTech 1'));
        expect(wrap.scrollTop).toBe(0);
        /* the browser clamps the scroll when the shorter page replaces the list */
        wrap.scrollTop = 7;
        await at('#settings/plugins');
        expect(wrap.scrollTop).toBe(321);
    });
});

describe('SETTINGS-314: an installed plugin page', () => {
    it('says its version, its source, who made it, its games (as links) and what it may read', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = page();
        const text = r.text();
        expect(text).toContain('0.1.0');
        expect(text).toContain('https://example.test/idtech1/manifest.json');
        expect(text).toContain('Ada Example');
        expect(text).toContain('Doom');
        expect(text).toContain('Read Doom while it runs');
        expect(text).toContain('Credits');
        /* each game is a link to its permissions (SETTINGS-591) */
        expect(r.container.querySelector('a[href="#settings/permissions/game-a"]')).not.toBeNull();
    });

    it('SETTINGS-314: a long address breaks after its slashes, never in a word, and reads as the address', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const url = 'https://example.test/idtech1/manifest.json';
        const r = page(
            pluginsApi({
                plugins: [pluginView({ id: 'idtech1', installed: installedInfo({ url }) })],
            }),
        );
        const address = r.container.querySelector('.plugin-address');
        expect(address?.textContent).toBe(url);
        /* a break is offered after each slash, and nowhere else */
        expect(address?.querySelectorAll('wbr')).toHaveLength(url.split('/').length - 1);
        const css = readFileSync(path.resolve(__dirname, 'settings-plugins.css'), 'utf8');
        expect(css).toMatch(/\.plugin-fact dd \{[^}]*overflow-wrap:\s*break-word/);
        expect(css).toMatch(/\.plugin-fact dd \{[^}]*min-width:\s*0/);
    });

    it('says "Author not given" for an installed plugin that names none, on its row and its page', () => {
        const unnamed = pluginView({ id: 'blas', name: 'Blasphemous', author: null });
        const list = page(pluginsApi({ plugins: [unnamed] }));
        expect(rowOf(list, 'Blasphemous')?.textContent).toContain('Author not given');
        list.unmount();
        window.location.hash = '#settings/plugins/blas';
        const r = page(pluginsApi({ plugins: [unnamed] }));
        expect(r.container.querySelector('.plugin-facts')?.textContent).toContain(
            'Made byAuthor not given',
        );
    });

    it('says "Author not given" on a plugin page too', () => {
        window.location.hash = '#settings/plugins/gc';
        expect(page().text()).toContain('Author not given');
    });
});

describe('SETTINGS-315: Credits opens the plugin credits directly', () => {
    const credited = pluginView({
        credits: [{ name: 'Some Project', for: 'the decoder', url: 'https://example.test/x' }],
        notices: true,
    });
    it('is a row to its own address, and the credits page shows the author, credits and notices', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = page(pluginsApi({ plugins: [credited] }));
        r.click(rowOf(r, 'Credits'));
        expect(window.location.hash).toBe('#settings/plugins/idtech1/credits');
        const text = r.text();
        expect(text).toContain('By Ada Example');
        expect(text).toContain('Some Project');
        expect(text).toContain('the decoder');
        expect(text).toContain('Third-party notices');
    });

    it('opens straight at the credits from an address', () => {
        window.location.hash = '#settings/plugins/idtech1/credits';
        const r = page(pluginsApi({ plugins: [credited] }));
        expect(r.text()).toContain('Some Project');
        expect(r.text()).not.toContain('Update automatically');
    });

    it('has no Credits row for a plugin with nothing to credit', () => {
        window.location.hash = '#settings/plugins/gc';
        expect(rowOf(page(), 'Credits')).toBeUndefined();
    });
});

describe('SETTINGS-316: the old card is still all there, on the plugin page', () => {
    const wanting = pluginView({
        installed: installedInfo({
            autoUpdate: true,
            update: {
                version: '0.2.0',
                sha256: SHA,
                wants: [{ key: 'read-more', label: 'Read more files' }],
                automatic: false,
                shown: 'c'.repeat(64),
                waitingForGame: false,
            },
        }),
        updateNotices: ['Read by its header only.'],
    });
    const open = (p = wanting) => {
        window.location.hash = '#settings/plugins/idtech1';
        return page(pluginsApi({ plugins: [p] }));
    };

    it('has the update review, with what it wants, and sends only that version', () => {
        const r = open();
        expect(r.text()).toContain('Version 0.2.0 is available, wants:');
        expect(r.text()).toContain('Read more files');
        r.click(r.button('Allow and update'));
        expect(r.api.update).toHaveBeenCalledWith('idtech1', 'c'.repeat(64), []);
    });

    it('FILES-48: the press sends the keys of the file lines it lists, and no other', () => {
        const lines = [
            { key: 'files:["~/Games/More","*"]', label: 'Read every file in ~/Games/More' },
        ];
        const base = wanting.installed;
        const update = base?.update;
        if (!base || !update) throw new Error('no update in the fixture');
        const more = pluginView({
            installed: { ...base, update: { ...update, wants: [...update.wants, ...lines] } },
            updateNotices: [],
        });
        const r = open(more);
        r.click(r.button('Allow and update'));
        expect(r.api.update).toHaveBeenCalledWith('idtech1', 'c'.repeat(64), [
            'files:["~/Games/More","*"]',
        ]);
    });

    it('has the state in a mark and a word, and the notes the PC gives', () => {
        const r = open();
        expect(r.text()).toContain('● Update wants a new permission');
        expect(r.text()).toContain('Read by its header only.');
    });

    it('has Update automatically, and no way back to an older version (PLUGINS-09)', async () => {
        const r = open();
        expect(r.button(/Update automatically/)?.textContent).toContain('● On');
        r.click(r.button(/Update automatically/));
        expect(r.api.setAutoUpdate).toHaveBeenCalledWith('idtech1', false);
        await act(async () => {});
        expect(r.text()).not.toMatch(/Go back|Roll back/);
    });

    it('hides a built-in plugin, and says what it does', () => {
        window.location.hash = '#settings/plugins/gc';
        const r = page();
        r.click(r.button(/Hide/));
        expect(r.api.setHidden).toHaveBeenCalledWith('gc', true);
    });

    it('leaves the install-record problem to stop every change', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = page(
            pluginsApi({ plugins: [pluginView()], installError: 'the record is damaged' }),
        );
        expect(r.button(/Remove/)).toBeUndefined();
        expect(r.button(/Hide/)).toBeUndefined();
    });
});

describe('SETTINGS-317: Remove plugin is a popup that says what goes and what stays', () => {
    const open = () => {
        window.location.hash = '#settings/plugins/idtech1';
        return page(pluginsApi({ plugins: [pluginView()] }));
    };

    it('is the red-outline button, and asks nothing until pressed', () => {
        const r = open();
        expect(r.button('Remove plugin')?.className).toContain('settings-btn-danger');
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        expect(r.api.remove).not.toHaveBeenCalled();
    });

    it('says what goes and what stays, then removes with its one button', () => {
        const r = open();
        r.click(r.button('Remove plugin'));
        const dialog = r.container.querySelector('[role="dialog"]');
        expect(dialog?.textContent).toContain('Goes');
        expect(dialog?.textContent).toContain('Stays');
        expect(dialog?.textContent).toContain('idTech 1');
        expect(r.api.remove).not.toHaveBeenCalled();
        r.click(
            r.container.querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger') ??
                undefined,
        );
        expect(r.api.remove).toHaveBeenCalledWith('idtech1');
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('Cancel removes nothing', () => {
        const r = open();
        r.click(r.button('Remove plugin'));
        r.click(r.button('Cancel'));
        expect(r.api.remove).not.toHaveBeenCalled();
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('offers no removal for a built-in plugin', () => {
        window.location.hash = '#settings/plugins/gc';
        expect(page().button('Remove plugin')).toBeUndefined();
    });

    const confirm = (r: ReturnType<typeof render>) =>
        act(async () => {
            r.container
                .querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger')
                ?.click();
            await Promise.resolve();
        });

    it('SETTINGS-325: returns to the list, in place of the page, once the PC no longer lists it', async () => {
        const r = open();
        r.click(r.button('Remove plugin'));
        await confirm(r);
        /* the PC's next list has no such plugin */
        r.rerender(<PluginsPage api={pluginsApi({ plugins: [other] })} mayChange gameId={null} />);
        expect(window.location.hash).toBe('#settings/plugins');
        expect(r.text()).toContain('1 installed');
    });

    it('SETTINGS-325: stays on the page, with the PC’s reason, when the PC refuses the removal', async () => {
        window.location.hash = '#settings/plugins/idtech1';
        const refused = pluginsApi({ plugins: [pluginView()] });
        const r = render(
            <PluginsPage
                api={{ ...refused, error: 'the folder is in use' }}
                mayChange
                gameId={null}
            />,
        );
        r.click(r.button('Remove plugin'));
        await confirm(r);
        expect(refused.remove).toHaveBeenCalledWith('idtech1');
        expect(window.location.hash).toBe('#settings/plugins/idtech1');
        expect(r.text()).toContain('the folder is in use');
        expect(r.text()).toContain('Version');
    });

    it('SETTINGS-325: a plugin hidden, or removed elsewhere, takes its page back to the list too', () => {
        const r = page(pluginsApi({ plugins: [pluginView(), other] }));
        r.click(rowOf(r, 'idTech 1'));
        r.rerender(<PluginsPage api={pluginsApi({ plugins: [other] })} mayChange gameId={null} />);
        expect(window.location.hash).toBe('#settings/plugins');
    });
});

describe('SETTINGS-319: what the old section held is still reachable from the list', () => {
    it('puts the first-time question first, above the lists', () => {
        const r = render(
            <PluginsPage
                api={pluginsApi({ plugins: [pluginView()] })}
                mayChange
                gameId={null}
                consent={consentState({ prompts: [prompt()] })}
            />,
        );
        const first = r.container.querySelector('[data-consent-plugin]');
        const list = r.container.querySelector('a.settings-row');
        expect(first).not.toBeNull();
        expect(first && list && first.compareDocumentPosition(list)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });

    it('keeps the rest below the lists, as before', () => {
        const api = pluginsApi({
            plugins: [pluginView()],
            hidden: [
                { id: 'ps1', name: 'PlayStation', version: '1.0.0', files: pluginView().files },
            ],
            refused: [{ name: 'broken', version: '0.1.0', reason: 'bad manifest' }],
            blocks: { problem: null, games: ['oot'], folders: [] },
            reading: [],
        });
        const r = page(api);
        /* SETTINGS-593: Reading now and Never read moved to a game's Exact details */
        expect(r.text()).not.toContain('Never read');
        expect(r.text()).not.toContain('Reading now');
        expect(r.text()).toContain('PlayStation');
        expect(r.text()).toContain('Not loaded: broken 0.1.0: bad manifest');
        expect(r.container.querySelector('input[aria-label="Plugin manifest URL"]')).not.toBeNull();
        expect(r.text()).toContain('oot');
    });

    it('offers no adding for a screen that may not change settings', () => {
        const r = render(<PluginsPage api={pluginsApi()} mayChange={false} gameId={null} />);
        expect(r.container.querySelector('input[aria-label="Plugin manifest URL"]')).toBeNull();
    });
});

describe('SETTINGS-320: the buttons and rows of the Plugins pages follow the shell', () => {
    const wrongTitle = (el: HTMLElement) => el.querySelectorAll('[title]').length;
    const buttonsAreWords = (el: HTMLElement) =>
        [...el.querySelectorAll('button')].filter(b => b.querySelector('svg, img')).length;

    it.each(['#settings/plugins', '#settings/plugins/idtech1', '#settings/plugins/sonic'])(
        'has no tooltip and no icon in a button at %s',
        hash => {
            window.location.hash = hash;
            const r = page();
            expect(wrongTitle(r.container)).toBe(0);
            expect(buttonsAreWords(r.container)).toBe(0);
        },
    );

    it('has no tooltip with a popup open', () => {
        window.location.hash = '#settings/plugins/idtech1';
        const r = page();
        r.click(r.button('Remove plugin'));
        expect(wrongTitle(r.container)).toBe(0);
    });

    it('amber is for what waits on the player only', () => {
        const wanting = pluginView({
            installed: installedInfo({
                update: {
                    version: '0.2.0',
                    sha256: SHA,
                    wants: [{ key: 'k', label: 'More' }],
                    automatic: false,
                    shown: 'c'.repeat(64),
                    waitingForGame: false,
                },
            }),
        });
        const r = page(pluginsApi({ plugins: [wanting, other] }));
        expect(rowOf(r, 'idTech 1')?.querySelector('.is-waiting')).not.toBeNull();
        expect(rowOf(r, 'GameCube')?.querySelector('.is-waiting')).toBeNull();
    });
});
