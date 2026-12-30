import type { PluginsResponse, PluginView } from '@gameslate/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pluginsData, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import type { GamePermissions } from '../settings/permissions-state.js';
import { NOT_FOUND_ALLOWED } from './FileGroups.js';
import { PermissionsPage } from './PermissionsPage.js';

/* What a game's permissions page says of its files, and of what is read now (SETTINGS-71, 854). */

const sw = (on: boolean) => ({ on, usable: true });
const game: GamePermissions = {
    gameId: 'game-a',
    title: 'Doom',
    plugin: { id: 'idtech1', name: 'idTech 1' },
    status: 'allowed',
    problem: null,
    filesAgain: false,
    switches: { read: sw(true), live: sw(true), folders: [] },
};
const listing = { problem: null, games: [game] };

const reading = {
    gameId: 'game-a',
    game: 'Doom',
    known: true,
    program: 'dsda-doom',
    pid: 4123,
    build: '1.1.2',
    how: 'launch wrapper' as const,
    plugin: { name: 'idTech 1', version: '0.1.0' },
    since: '2026-12-20T14:02:00.000Z',
};

const plugins = pluginsData;

function page(
    data: PluginsResponse | null,
    mayChange = true,
    answerFolder?: (gameId: string, id: string, use: boolean) => Promise<void>,
    buildAnswer?: () => Promise<void>,
) {
    return render(
        <PermissionsPage
            api={{
                data: mayChange ? listing : null,
                error: null,
                stale: false,
                change: () => undefined,
                isSaving: () => false,
            }}
            gameId="game-a"
            mayChange={mayChange}
            plugins={data}
            {...(answerFolder ? { answerFolder } : {})}
            {...(buildAnswer ? { buildApi: { buildAnswer } } : {})}
            onGo={vi.fn()}
        />,
    );
}
const details = (r: ReturnType<typeof render>) => r.container.querySelector('.files-section');
const at = (folder: string, files: string[], here?: boolean) => ({
    folder,
    sub: null,
    files,
    ...(here === undefined ? {} : { here }),
});

describe('SETTINGS-71, SETTINGS-592: Reading now is on the page only while a game is read', () => {
    it('lists each game with its program, build, way and plugin, and is not there when none is read', () => {
        expect(page(plugins()).text()).not.toContain('Reading now');
        const text = page(plugins({ reading: [reading] })).text();
        expect(text).toContain('Reading now');
        expect(text).toContain(
            'Doom · dsda-doom (process 4123) · build 1.1.2 · launch wrapper · idTech 1 0.1.0 · since',
        );
        const unknown = { ...reading, known: false, program: null, pid: null, build: null };
        expect(page(plugins({ reading: [unknown] })).text()).toContain(
            'Doom · reading, program unknown',
        );
    });

    it('SETTINGS-592: has no Exact details section, and SETTINGS-106: no Never read on a game’s page', () => {
        const text = page(plugins({ reading: [reading] })).text();
        expect(text).not.toContain('Exact details');
        expect(text).not.toContain('Never read');
    });
});

describe('SETTINGS-106: Never read, once, under the list of games', () => {
    const list = () =>
        render(
            <PermissionsPage
                api={{
                    data: { problem: null, games: [game, { ...game, gameId: 'b', title: 'B' }] },
                    error: null,
                    stale: false,
                    change: () => undefined,
                    isSaving: () => false,
                }}
                gameId={null}
                mayChange
                plugins={plugins({ reading: [reading] })}
                onGo={vi.fn()}
            />,
        );

    it('lists the programs by kind after the games, with no control and no plugin or process text', () => {
        const r = list();
        const blocks = r.container.querySelectorAll('.never-read');
        expect(blocks).toHaveLength(1);
        const [block] = blocks;
        const games = r.container.querySelector('.settings-list');
        if (!block || !games) throw new Error('not drawn');
        expect(games.compareDocumentPosition(block)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(block.textContent).toContain('Browsers: Firefox, Chrome');
        expect(block.textContent).toContain('Mail: Thunderbird');
        expect(block.querySelector('button, input')).toBeNull();
        expect(block.textContent).not.toMatch(/dsda-doom|4123|idTech/);
    });

    it('a screen that may not change things is shown Never read and nothing the PC reads', () => {
        const r = page(plugins({ reading: [reading] }), false);
        expect(details(r)).toBeNull();
        expect(r.container.querySelector('.never-read')?.textContent).toContain('Never read');
        expect(r.text()).not.toContain('dsda-doom');
        expect(r.text()).not.toContain('Reading now');
    });
});

describe('SETTINGS-854: Files, to build maps', () => {
    const doom = (over: Partial<PluginView['games'][number]> = {}) =>
        pluginView({
            files: {
                lines: [],
                grants: [],
                accepted: true,
                problem: null,
                /* the plugin's other game reads another folder: not this page's to show */
                places: [at('~/Games/other', ['*.z64'])],
            },
            games: [
                {
                    id: 'game-a',
                    title: 'Doom',
                    sources: [{ label: 'Steam', folder: '~/Steam/rerelease', blocked: false }],
                    unoffered: [],
                    blocked: false,
                    maps: { state: 'none' },
                    places: [
                        at('~/GOG/doom', ['*.wad', 'Common.kpf'], false),
                        at('~/Steam/rerelease', ['*.wad', 'Common.kpf'], true),
                    ],
                    ...over,
                },
            ],
        });
    const open = (
        p: PluginView,
        folders: GamePermissions['switches']['folders'] = [],
        over: Partial<GamePermissions> = {},
    ) => {
        const change = vi.fn();
        const withFolders = { ...game, switches: { ...game.switches, folders }, ...over };
        const r = render(
            <PermissionsPage
                api={{
                    data: { problem: null, games: [withFolders] },
                    error: null,
                    stale: false,
                    change,
                    isSaving: () => false,
                }}
                gameId="game-a"
                mayChange
                plugins={plugins({ plugins: [p], home: '/home/user' })}
                onGo={vi.fn()}
            />,
        );
        return { r, change };
    };

    it('lists the kinds and this game’s folders, the found one first with its switch, and no other game’s', () => {
        const { r, change } = open(doom(), [
            {
                folder: '~/Steam/rerelease',
                on: true,
                usable: true,
                sharedWith: [{ gameId: 'b', title: 'Doom II' }],
            },
        ]);
        const section = details(r);
        expect(section?.querySelector('.file-group-head')?.textContent).toBe(
            'Reads .wad files and Common.kpf from:',
        );
        expect([...(section?.querySelectorAll('li') ?? [])].map(e => e.textContent)).toEqual([
            '/home/user/Steam/rerelease Found on this PCAlso used by Doom II',
            '/home/user/GOG/doomNot found on this PC',
        ]);
        expect(section?.textContent).not.toContain('other');
        const all = section?.querySelectorAll<HTMLElement>('[role="switch"]') ?? [];
        expect(all).toHaveLength(1);
        r.click(all[0]);
        /* the folder goes back as the PC named it: the home folder is only drawn (FILES-38) */
        expect(change).toHaveBeenCalledWith({
            route: 'folder',
            gameId: 'game-a',
            folder: '~/Steam/rerelease',
            on: false,
        });
    });

    it('says why a found folder is not offered, and why the record of allowed files cannot be read', () => {
        const p = doom({
            unoffered: [{ folder: '/mnt/sd/doom', reason: 'it leads outside the game folders' }],
        });
        const { r } = open({ ...p, files: { ...p.files, problem: 'The record is damaged' } });
        expect(details(r)?.textContent).toContain('Not offered: it leads outside the game folders');
        expect(details(r)?.querySelector('[role="alert"]')?.textContent).toBe(
            'The record is damaged',
        );
    });

    it('SETTINGS-854: a switch whose folder the PC lists nowhere is still there, as a row', () => {
        const folders = [{ folder: '~/Old/doom', on: false, usable: true, sharedWith: [] }];
        const { r, change } = open(doom(), folders);
        const row = [...r.container.querySelectorAll<HTMLElement>('[role="switch"]')].find(e =>
            e.textContent?.includes('/home/user/Old/doom'),
        );
        r.click(row);
        expect(change).toHaveBeenCalledTimes(1);
    });

    it('says folders not found are allowed too, as the question did, only while the files are allowed', () => {
        const steam = (on: boolean) => ({
            folder: '~/Steam/rerelease',
            on,
            usable: true,
            sharedWith: [],
        });
        const shown = (
            p: PluginView,
            on: GamePermissions['switches']['folders'],
            over: Partial<GamePermissions> = {},
        ) => details(open(p, on, over).r)?.textContent?.includes(NOT_FOUND_ALLOWED);
        const p = doom();
        const gog = { ...steam(true), folder: '~/GOG/doom' };
        expect(shown(p, [steam(true)])).toBe(true);
        expect(shown(p, [])).toBe(true);
        expect(shown(p, [steam(false), gog])).toBe(true);
        /* the PC says it of the folder: switched off, or the game's maps held (FILES-41) */
        const gone = { ...at('~/GOG/doom', ['*.wad'], false), blocked: 'folder' as const };
        expect(shown(doom({ places: [gone] }), [steam(true)])).toBe(false);
        expect(shown(doom({ places: [gone, at('~/a', ['*.wad'], false)] }), [])).toBe(true);
        expect(shown(p, [steam(true)], { filesAgain: true })).toBe(false);
        expect(shown(p, [], { switches: { read: sw(false), live: sw(true), folders: [] } })).toBe(
            false,
        );
        expect(shown({ ...p, files: { ...p.files, accepted: false } }, [steam(true)])).toBe(false);
        expect(shown(doom({ places: [at('~/a', ['*.wad'], true)] }), [steam(true)])).toBe(false);
    });

    it('SETTINGS-856: a link leads to what else the plugin may read or download, where it says any', () => {
        const link = (mayRead: string[]) =>
            [...open({ ...doom(), mayRead }).r.container.querySelectorAll('a')].find(a =>
                a.textContent?.includes('What else this plugin may read or download'),
            );
        expect(link(['Read the memory of doom'])?.getAttribute('href')).toBe(
            '#settings/plugins/idtech1',
        );
        expect(link([])).toBeUndefined();
    });

    it('is not there, empty, for a game with nothing to read', () => {
        expect(details(open(doom({ places: [], sources: [] })).r)).toBeNull();
    });
});

describe('SETTINGS-594: the folder the PC found is asked on the game’s permissions page', () => {
    const found = {
        id: 'offer-1',
        folder: '~/Apps/doom-port',
        lines: [{ folder: '~/Apps/doom-port', files: 'every .wad file' }],
        places: [at('~/Apps/doom-port', ['*.wad'], true)],
        asked: [],
    };
    const offered = () => {
        const p = pluginView();
        return pluginsData({
            plugins: [
                {
                    ...p,
                    files: {
                        ...p.files,
                        lines: [{ folder: '~/Apps/doom-port', files: 'every .wad file' }],
                    },
                    games: p.games.map(g => ({
                        ...g,
                        id: 'game-a',
                        found,
                    })),
                },
            ],
        });
    };
    const click = async (r: ReturnType<typeof render>, name: string) => {
        await act(async () => {
            r.click(r.button(name));
            await Promise.resolve();
        });
    };

    it('GAMEDIR-07, GAMEDIR-31: shows the folder and the files read before anything is read, and sends nothing', () => {
        const answer = vi.fn(() => Promise.resolve());
        const r = page(offered(), true, answer);
        expect(r.text()).toContain('Folder found');
        expect(r.text()).toContain('Found a folder for Doom: ~/Apps/doom-port');
        expect(r.text()).toContain('GameSlate remembers this folder for Doom.');
        /* the files it reads, in that folder, before anything is read */
        expect(r.text()).toContain('Reads .wad files from:~/Apps/doom-port');
        expect(r.button('Use this folder')).toBeTruthy();
        expect(answer).not.toHaveBeenCalled();
    });

    it("SETTINGS-620: the offer lists only the found folder's files, never the plugin's other folders", () => {
        const p = offered();
        const [plugin] = p.plugins;
        if (plugin === undefined) throw new Error('fixture');
        const wide = {
            ...plugin,
            files: { ...plugin.files, places: [at('~/Games/mm', ['*.z64'])] },
        };
        const r = page(
            { ...p, plugins: [wide] },
            true,
            vi.fn(() => Promise.resolve()),
        );
        const offer = r.button('Use this folder')?.closest('.plugin-source-row');
        expect(offer?.textContent).toContain('Reads .wad files from:~/Apps/doom-port');
        expect(offer?.textContent).not.toContain('~/Games/mm');
        expect(offer?.querySelectorAll('li')).toHaveLength(1);
    });

    it('sends the offer shown, never a path, and says a refusal', async () => {
        const answer = vi.fn((_game: string, _id: string, _use: boolean) => Promise.resolve());
        const r = page(offered(), true, answer);
        await click(r, 'Use this folder');
        expect(answer).toHaveBeenLastCalledWith('game-a', 'offer-1', true);
        await click(r, 'Not this one');
        expect(answer).toHaveBeenLastCalledWith('game-a', 'offer-1', false);
        const refused = page(offered(), true, () =>
            Promise.reject(new Error('that folder is no longer the one offered')),
        );
        await click(refused, 'Use this folder');
        expect(refused.text()).toContain('that folder is no longer the one offered');
    });

    it('GAMEDIR-07: after the yes, a link leads back to the game page, where its maps are built; not after a no or a refusal', async () => {
        const back = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('a')].find(a =>
                a.textContent?.includes('Build its maps'),
            );
        const r = page(offered(), true, () => Promise.resolve());
        expect(back(r)).toBeUndefined();
        await click(r, 'Not this one');
        expect(back(r)).toBeUndefined();
        await click(r, 'Use this folder');
        expect(back(r)?.getAttribute('href')).toBe('#settings/games/game-a');
        const refused = page(offered(), true, () => Promise.reject(new Error('no longer offered')));
        await click(refused, 'Use this folder');
        expect(back(refused)).toBeUndefined();
    });

    it('asks a screen that may not change things nothing', () => {
        const r = page(offered(), false, () => Promise.resolve());
        expect(r.text()).not.toContain('Use this folder');
        expect(r.text()).not.toContain('Folder found');
    });
});

describe('SETTINGS-595: a Not now to the build question is taken back on the game’s permissions page', () => {
    const declined = () => {
        const p = pluginView();
        return pluginsData({
            plugins: [
                {
                    ...p,
                    games: p.games.map(g => ({
                        ...g,
                        id: 'game-a',
                        build: { folder: null, missing: false, declined: true, ended: null },
                    })),
                },
            ],
        });
    };

    it('says it and asks again, sending the same answer', async () => {
        const buildAnswer = vi.fn(() => Promise.resolve());
        const r = page(declined(), true, undefined, buildAnswer);
        expect(r.text()).toContain('You chose Not now');
        await act(async () => {
            r.click(r.button('Ask again'));
            await Promise.resolve();
        });
        expect(buildAnswer).toHaveBeenCalledWith('game-a', 'idtech1', false);
    });

    it('says nothing for a game not said Not now to, or to a screen that may not change things', () => {
        const buildAnswer = vi.fn(() => Promise.resolve());
        expect(page(pluginsData(), true, undefined, buildAnswer).text()).not.toContain('Ask again');
        expect(page(declined(), false, undefined, buildAnswer).text()).not.toContain('Ask again');
    });
});

describe('SETTINGS-598: an agreed folder’s switch is named as shown, and posts its own name', () => {
    const A = '@0123456789abcdef';
    const B = '@fedcba9876543210';
    const withFolders = (): GamePermissions => ({
        ...game,
        switches: {
            read: sw(true),
            live: sw(true),
            folders: [
                { folder: A, on: true, usable: true, sharedWith: [] },
                { folder: B, on: false, usable: true, sharedWith: [] },
            ],
        },
    });
    const data = () => {
        const p = pluginView();
        return pluginsData({
            plugins: [
                {
                    ...p,
                    games: p.games.map(g => ({
                        ...g,
                        id: 'game-a',
                        sources: [
                            { label: 'Port', folder: A, shown: '~/Apps/doom-port', blocked: false },
                            { label: 'Port', folder: B, shown: '~/Games/doom-two', blocked: false },
                        ],
                        places: [
                            { ...at(A, ['*.wad'], true), shown: '~/Apps/doom-port' },
                            { ...at(B, ['*.wad'], true), shown: '~/Games/doom-two' },
                        ],
                    })),
                },
            ],
        });
    };
    const open = () => {
        const change = vi.fn();
        const r = render(
            <PermissionsPage
                api={{
                    data: { problem: null, games: [withFolders()] },
                    error: null,
                    stale: false,
                    change,
                    isSaving: () => false,
                }}
                gameId="game-a"
                mayChange
                plugins={data()}
                onGo={vi.fn()}
            />,
        );
        return { r, change };
    };

    const switchLabels = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('[role="switch"]')].map(
            e => e.getAttribute('aria-label') ?? e.textContent ?? '',
        );

    it('labels each switch with its folder as shown, never its @ code', () => {
        const { r } = open();
        const labels = switchLabels(r).join('|');
        expect(labels).toContain('~/Apps/doom-port');
        expect(labels).toContain('~/Games/doom-two');
        expect(labels).not.toContain(A);
        expect(labels).not.toContain(B);
    });

    it('pressing the second posts that folder’s own name', () => {
        const { r, change } = open();
        const second = [...r.container.querySelectorAll<HTMLElement>('[role="switch"]')].find(e =>
            e.getAttribute('aria-label')?.includes('doom-two'),
        );
        r.click(second);
        expect(change).toHaveBeenCalledWith({
            route: 'folder',
            gameId: 'game-a',
            folder: B,
            on: true,
        });
    });
});

describe('FIRSTRUN-32: what a Windows PC cannot read is not offered a switch', () => {
    afterEach(() => vi.unstubAllGlobals());
    const shown = async (pcOs: 'windows' | 'other', readsOnWindows: boolean | undefined) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(new Response(JSON.stringify({ pcOs, windowsGames: false }))),
            ),
        );
        const p = pluginView();
        const data = pluginsData({
            plugins: [
                {
                    ...p,
                    ...(readsOnWindows === undefined ? {} : { readsOnWindows }),
                    games: p.games.map(g => ({ ...g, id: 'game-a' })),
                },
            ],
        });
        const r = page(data);
        await act(async () => {
            await new Promise(done => setTimeout(done, 0));
        });
        return r.text();
    };

    it('says "Not read on Windows yet." in place of the live switch, for a plugin the PC says reads nothing there', async () => {
        const text = await shown('windows', false);
        expect(text).toContain('Not read on Windows yet.');
        expect(text).not.toContain('Follow the game live');
    });

    it('keeps the switch for a plugin that is read there, on another system, and when the PC says nothing', async () => {
        for (const [os, reads] of [
            ['windows', true],
            ['other', false],
            ['windows', undefined],
        ] as const) {
            const text = await shown(os, reads);
            expect(text).toContain('Follow the game live');
            expect(text).not.toContain('Not read on Windows yet.');
        }
    });
});
