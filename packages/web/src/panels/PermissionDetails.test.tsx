import type { PluginsResponse } from '@gameslate/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pluginsData, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import type { GamePermissions } from '../settings/permissions-state.js';
import { PermissionsPage } from './PermissionsPage.js';

/* A game's "Exact details" on its permissions page (SETTINGS-592): read-only, the plugin pages' and
 * the Plugins list's reading lists, moved. */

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
const details = (r: ReturnType<typeof render>) => r.container.querySelector('.exact-details');

describe('SETTINGS-592: a game’s permissions page ends with Exact details', () => {
    it('says GameSlate isn’t reading a game, or lists each game with its program, build, way and plugin', () => {
        expect(details(page(plugins()))?.textContent).toContain(
            "Reading nowGameSlate isn't reading a game.",
        );
        const text = details(page(plugins({ reading: [reading] })))?.textContent;
        expect(text).toContain(
            'Doom · dsda-doom (process 4123) · build 1.1.2 · launch wrapper · idTech 1 0.1.0 · since',
        );
        const unknown = { ...reading, known: false, program: null, pid: null, build: null };
        expect(details(page(plugins({ reading: [unknown] })))?.textContent).toContain(
            'Doom · reading, program unknown',
        );
    });

    it('lists the files the plugin reads and this game’s folders, a blocked one said to be', () => {
        const p = pluginView({
            files: {
                lines: [{ folder: '~/Steam/rerelease', files: 'DOOM.WAD' }],
                grants: [],
                accepted: true,
                problem: null,
            },
            games: [
                {
                    id: 'game-a',
                    title: 'Doom',
                    sources: [
                        { label: 'Steam', folder: '~/Steam/rerelease', blocked: true },
                        { label: 'GOG', folder: '~/GOG/doom', blocked: false },
                    ],
                    unoffered: [
                        { folder: '/mnt/sd/doom', reason: 'it leads outside the game folders' },
                    ],
                    blocked: false,
                    maps: { state: 'none' },
                },
            ],
        });
        const text = details(page(plugins({ plugins: [p] })))?.textContent ?? '';
        expect(text).toContain('Files idTech 1 reads');
        expect(text).toContain('~/Steam/rerelease: DOOM.WAD');
        expect(text).toContain('~/Steam/rerelease: Blocked');
        expect(text).toContain('~/GOG/doom');
        expect(text).not.toContain('~/GOG/doom: Blocked');
        expect(text).toContain('Not offered: it leads outside the game folders');
    });

    it('lists Never read by kind, with no control and no plugin or process text', () => {
        const r = page(plugins({ reading: [reading] }));
        const block = r.container.querySelector('.exact-details .never-read');
        expect(block?.textContent).toContain('Never read');
        expect(block?.textContent).toContain('Browsers: Firefox, Chrome');
        expect(block?.textContent).toContain('Mail: Thunderbird');
        expect(block?.querySelector('button, input')).toBeNull();
        expect(block?.textContent).not.toMatch(/dsda-doom|4123|idTech/);
    });

    it('has no switch and no button of its own, and shows manifest text as text', () => {
        const p = pluginView({
            files: {
                lines: [{ folder: '~/x', files: '<b>bold</b>' }],
                grants: [],
                accepted: true,
                problem: null,
            },
        });
        const r = page(plugins({ plugins: [p], reading: [reading] }));
        const section = details(r);
        expect(section?.querySelector('button, input, [role="switch"], a')).toBeNull();
        expect(section?.textContent).toContain('<b>bold</b>');
        expect(section?.querySelector('b')).toBeNull();
    });

    it('a screen that may not change things is shown Never read and nothing the PC reads', () => {
        const r = page(plugins({ reading: [reading] }), false);
        expect(details(r)).toBeNull();
        expect(r.container.querySelector('.never-read')?.textContent).toContain('Never read');
        expect(r.text()).not.toContain('dsda-doom');
        expect(r.text()).not.toContain('Reading now');
    });
});

describe('SETTINGS-594: the folder the PC found is asked on the game’s permissions page', () => {
    const found = {
        id: 'offer-1',
        folder: '~/Apps/doom-port',
        lines: [{ folder: '~/Apps/doom-port', files: 'every .wad file' }],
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
        expect(r.text()).toContain('~/Apps/doom-port: every .wad file');
        expect(r.button('Use this folder')).toBeTruthy();
        expect(answer).not.toHaveBeenCalled();
    });

    it("SETTINGS-620: the offer lists only the found folder's files, never the plugin's other folders", () => {
        const p = offered();
        const [plugin] = p.plugins;
        if (plugin === undefined) throw new Error('fixture');
        const other = { folder: '~/Games/mm', files: 'every .z64 file' };
        const wide = {
            ...plugin,
            files: { ...plugin.files, lines: [...plugin.files.lines, other] },
        };
        const r = page(
            { ...p, plugins: [wide] },
            true,
            vi.fn(() => Promise.resolve()),
        );
        const offer = r.button('Use this folder')?.closest('.plugin-source-row');
        expect(offer?.textContent).toContain('~/Apps/doom-port: every .wad file');
        expect(offer?.textContent).not.toContain('~/Games/mm');
        expect(offer?.querySelectorAll('li')).toHaveLength(1);
    });

    it("SETTINGS-620: the offer says the one line the PC sends for the found folder, whole, not joined from the game's locations", () => {
        const p = offered();
        const [plugin] = p.plugins;
        if (plugin === undefined) throw new Error('fixture');
        const files = 'every .z64 file; in its mods folder: every .o2r file, every .otr file';
        const games = plugin.games.map(g => ({
            ...g,
            found: { ...found, lines: [{ folder: found.folder, files }] },
            lookedFor: [
                { folder: '~/Games/a', files: 'every .z64 file' },
                { folder: '~/Games/b', files: 'in its mods folder: every .o2r file' },
            ],
        }));
        const r = page(
            { ...p, plugins: [{ ...plugin, games }] },
            true,
            vi.fn(() => Promise.resolve()),
        );
        const offer = r.button('Use this folder')?.closest('.plugin-source-row');
        const items = [...(offer?.querySelectorAll('li') ?? [])];
        expect(items.map(li => li.textContent)).toEqual([`~/Apps/doom-port: ${files}`]);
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

    it('names an agreed folder as shown, not by the name that carries no path (GAMEDIR-07)', () => {
        const p = pluginView();
        const named = pluginsData({
            plugins: [
                {
                    ...p,
                    games: p.games.map(g => ({
                        ...g,
                        id: 'game-a',
                        sources: [
                            {
                                label: 'Port',
                                folder: '@0123456789abcdef',
                                shown: '~/Apps/doom-port',
                                blocked: false,
                            },
                        ],
                    })),
                },
            ],
        });
        const text = details(page(named))?.textContent ?? '';
        expect(text).toContain('~/Apps/doom-port');
        expect(text).not.toContain('@0123456789abcdef');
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
        [...r.container.querySelectorAll('[role="switch"]')].map(e => e.textContent ?? '');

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
            e.textContent?.includes('doom-two'),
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

describe('Exact details: the plugin’s files block', () => {
    const withFiles = (lines: { folder: string; files: string }[], games: number) => {
        const p = pluginView();
        const [g] = p.games;
        if (g === undefined) throw new Error('fixture');
        return pluginsData({
            plugins: [
                {
                    ...p,
                    files: { ...p.files, lines },
                    games: Array.from({ length: games }, (_, i) => ({
                        ...g,
                        id: i === 0 ? 'game-a' : `game-${i}`,
                    })),
                },
            ],
        });
    };
    const line = [{ folder: '~/Games/doom', files: 'every .wad file' }];

    it('is not drawn, empty, for a plugin that reads no files', () => {
        expect(details(page(withFiles([], 1)))?.textContent).not.toContain('reads');
    });

    it('says a plugin of several games reads its files for all of them', () => {
        expect(details(page(withFiles(line, 2)))?.textContent).toContain(
            'Files idTech 1 reads, for all its games',
        );
        expect(details(page(withFiles(line, 1)))?.textContent).not.toContain('for all its games');
    });
});
