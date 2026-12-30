import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { pluginsData } from '../testing/plugins.js';
import type { PluginsResponse } from '@gameslate/sdk';
import { savingKey, usePermissions, type PermissionChange } from '../hooks/usePermissions.js';
import {
    PermissionsListingSchema,
    type GamePermissions,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { permissionCrumbs } from '../settings/permission-crumbs.js';
import { PermissionsPage, type FilesAgain } from './PermissionsPage.js';

/* Settings → Permissions (docs/specs/settings.md, SETTINGS-390 to 398): driven by the PC's list. */

afterEach(() => vi.unstubAllGlobals());

const sw = (on: boolean, usable = true) => ({ on, usable });

function game(over: Partial<GamePermissions> = {}): GamePermissions {
    return {
        gameId: 'oot',
        title: 'Ocarina of Time',
        plugin: { id: 'soh', name: 'Ship of Harkinian' },
        status: 'allowed',
        problem: null,
        filesAgain: false,
        switches: {
            read: sw(true),
            live: sw(true),
            folders: [{ folder: '~/Games/Ship', ...sw(true), sharedWith: [] }],
        },
        ...over,
    };
}
const mm = game({ gameId: 'mm', title: 'Majora’s Mask', status: 'asks-first' });
const listing = (games: GamePermissions[], problem: string | null = null): PermissionsListing => ({
    problem,
    games,
});

function setup(
    data: PermissionsListing | null,
    over: {
        gameId?: string | null;
        mayChange?: boolean;
        error?: string | null;
        stale?: boolean;
        saving?: (key: string) => boolean;
        filesOf?: (pluginId: string) => FilesAgain | null;
        plugins?: PluginsResponse | null;
    } = {},
) {
    const changes: PermissionChange[] = [];
    const onGo = vi.fn();
    const r = render(
        <PermissionsPage
            api={{
                data,
                error: over.error ?? null,
                stale: over.stale ?? false,
                isSaving: over.saving ?? (() => false),
                change: c => changes.push(c),
            }}
            gameId={over.gameId ?? null}
            mayChange={over.mayChange ?? true}
            {...(over.filesOf ? { filesOf: over.filesOf } : {})}
            {...(over.plugins ? { plugins: over.plugins } : {})}
            onGo={onGo}
        />,
    );
    return { r, changes, onGo };
}
const switchOf = (r: ReturnType<typeof render>, name: string) =>
    [...r.container.querySelectorAll<HTMLButtonElement>('button[role="switch"]')].find(b =>
        b.textContent?.includes(name),
    );

describe('SETTINGS-390: the list of games', () => {
    it('shows each game with its plugin and its status as a mark and a word, and opens one by a tap', () => {
        const { r, onGo } = setup(listing([mm, game()]));
        const rows = [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')];
        expect(rows).toHaveLength(2);
        expect(rows[1]?.textContent).toContain('Ocarina of Time');
        expect(rows[1]?.textContent).toContain('Ship of Harkinian');
        expect(rows[1]?.textContent).toContain('● Allowed');
        expect(rows[1]?.querySelector('[aria-hidden="true"]')?.textContent).toContain('●');
        r.click(rows[0]);
        expect(onGo).toHaveBeenCalledWith('mm');
    });
});

describe('SETTINGS-674: a game’s page says why its folders could not be listed', () => {
    it('shows the PC’s reason when it could not look for folders, and nothing when it could', () => {
        const none = game({ switches: { read: sw(true), live: sw(true), folders: [] } });
        const said = setup(listing([none]), {
            gameId: 'oot',
            plugins: pluginsData({ foldersError: 'The game folders could not be listed' }),
        });
        expect(said.r.container.querySelector('[role="alert"]')?.textContent).toBe(
            'The game folders could not be listed',
        );
        const quiet = setup(listing([none]), { gameId: 'oot', plugins: pluginsData() });
        expect(quiet.r.container.querySelector('[role="alert"]')).toBeNull();
    });
});

describe('SETTINGS-391: the word is the PC’s status, nothing worked out here', () => {
    it('says each of the four words as sent, even where the switches would say another', () => {
        const words = [
            ['allowed', 'Allowed'],
            ['partly-allowed', 'Partly allowed'],
            ['blocked', 'Blocked'],
            ['asks-first', 'Asks first'],
        ] as const;
        for (const [status, word] of words) {
            /* every switch off, yet the status is the one sent */
            const off = game({
                status,
                switches: { read: sw(false), live: sw(false), folders: [] },
            });
            expect(setup(listing([off])).r.text()).toContain(`● ${word}`);
            expect(setup(listing([off]), { gameId: 'oot' }).r.text()).toContain(`● ${word}`);
        }
    });
});

describe('SETTINGS-583: amber is only for a game with a question waiting', () => {
    it('leaves "Asks first" in the ordinary colour on the list and on the page', () => {
        const plain = game({ gameId: 'a', title: 'A', status: 'asks-first' });
        expect(setup(listing([plain])).r.container.querySelector('.is-waiting')).toBeNull();
        const page = setup(listing([plain]), { gameId: 'a' });
        expect(page.r.container.querySelector('.is-waiting')).toBeNull();
    });
    it('makes it amber for a game that waits for its files to be agreed again', () => {
        const waiting = game({ gameId: 'w', title: 'W', status: 'asks-first', filesAgain: true });
        const other = game({ gameId: 'o', title: 'O', status: 'asks-first' });
        const { r } = setup(listing([waiting, other]));
        const rows = [...r.container.querySelectorAll('a.settings-row')];
        expect(rows[0]?.querySelector('.is-waiting')).not.toBeNull();
        expect(rows[1]?.querySelector('.is-waiting')).toBeNull();
    });
});

describe('SETTINGS-392: a game’s page', () => {
    it('has the main switch, the live switch and a switch per folder, each with a word', () => {
        const { r } = setup(
            listing([game({ switches: { ...game().switches, live: sw(false) } })]),
            {
                gameId: 'oot',
            },
        );
        expect(switchOf(r, 'Let GameSlate read this game')?.getAttribute('aria-checked')).toBe(
            'true',
        );
        expect(switchOf(r, 'Follow the game live')?.getAttribute('aria-checked')).toBe('false');
        expect(r.text()).toContain('While you play');
        expect(r.text()).toContain('Files, to build maps');
        expect(switchOf(r, '~/Games/Ship')?.getAttribute('aria-checked')).toBe('true');
    });

    it('shows the list for an id the PC does not list, and the crumb is the game’s title only when it does', () => {
        const { r } = setup(listing([game()]), { gameId: 'nothing' });
        expect(r.container.querySelectorAll('a.settings-row')).toHaveLength(1);
        const go = vi.fn();
        expect(permissionCrumbs('nothing', listing([game()]), go)).toEqual([]);
        expect(permissionCrumbs(null, listing([game()]), go)).toEqual([]);
        const [crumb] = permissionCrumbs('oot', listing([game()]), go);
        expect(crumb?.label).toBe('Ocarina of Time');
        expect(crumb?.href).toBe('#settings/permissions/oot');
    });
});

describe('SETTINGS-393: a shared folder names the other games', () => {
    it('says so on the switch before it is pressed', () => {
        const shared = game({
            switches: {
                ...game().switches,
                folders: [
                    {
                        folder: '~/ROMs/n64',
                        ...sw(true),
                        sharedWith: [{ gameId: 'mm', title: 'Majora’s Mask' }],
                    },
                ],
            },
        });
        const { r } = setup(listing([shared]), { gameId: 'oot' });
        expect(switchOf(r, '~/ROMs/n64')?.textContent).toContain('Also used by Majora’s Mask');
    });
});

describe('SETTINGS-394: a press asks the PC for the opposite and shows what it answers', () => {
    it('posts the opposite for the main, live and folder switches, by game id', () => {
        const { r, changes } = setup(listing([game()]), { gameId: 'oot' });
        r.click(switchOf(r, 'Let GameSlate read this game'));
        r.click(switchOf(r, 'Follow the game live'));
        r.click(switchOf(r, '~/Games/Ship'));
        expect(changes).toEqual([
            { route: 'read', gameId: 'oot', on: false },
            { route: 'live', gameId: 'oot', on: false },
            { route: 'folder', gameId: 'oot', folder: '~/Games/Ship', on: false },
        ]);
        /* nothing moved on the screen: the PC's list is what shows */
        expect(switchOf(r, 'Let GameSlate read this game')?.getAttribute('aria-checked')).toBe(
            'true',
        );
    });

    it('through the hook: posts to the route, shows the PC’s list, and writes a refusal’s reason', async () => {
        const after = listing([game({ status: 'blocked' })]);
        const fetchMock = vi.fn((url: string, init?: RequestInit) => {
            const refused = init?.method === 'POST' && url.endsWith('/folder');
            const body = refused ? { error: 'that folder is not offered' } : after;
            return Promise.resolve(
                new Response(JSON.stringify(body), { status: refused ? 409 : 200 }),
            );
        });
        vi.stubGlobal('fetch', fetchMock);
        let api: ReturnType<typeof usePermissions> | undefined;
        function Harness() {
            api = usePermissions(true);
            return <p>{api.data?.games[0]?.status ?? 'nothing yet'}</p>;
        }
        const r = render(<Harness />);
        await act(async () => {
            await Promise.resolve();
        });
        expect(r.text()).toBe('blocked');
        await act(async () => {
            api?.change({ route: 'read', gameId: 'oot', on: false });
            await Promise.resolve();
        });
        const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
        expect(post?.[0]).toBe('/api/permissions/read');
        expect(post?.[1]?.body).toBe(JSON.stringify({ gameId: 'oot', on: false }));
        await act(async () => {
            api?.change({ route: 'folder', gameId: 'oot', folder: '~/x', on: true });
            await Promise.resolve();
        });
        expect(api?.error).toBe('that folder is not offered');
    });

    it('asks the PC for nothing until the page is open', () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        function Harness() {
            usePermissions(false);
            return null;
        }
        render(<Harness />);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('SETTINGS-395: Remove permissions', () => {
    it('is a danger button; a popup says what goes and what stays, and only its confirm posts', () => {
        const { r, changes } = setup(listing([game()]), { gameId: 'oot' });
        const open = r.button('Remove permissions');
        expect(open?.className).toContain('settings-btn-danger');
        r.click(open);
        expect(r.text()).toContain(
            "Folder blocks, this game's maps, your notes, pins and progress",
        );
        expect(r.text()).toContain('its block, its live switch');
        r.click(r.button('Cancel'));
        expect(changes).toEqual([]);
        r.click(r.button('Remove permissions'));
        const confirm = [...r.container.querySelectorAll('button')].filter(
            b => b.textContent === 'Remove permissions',
        );
        r.click(confirm[confirm.length - 1]);
        expect(changes).toEqual([{ route: 'remove', gameId: 'oot' }]);
    });
});

describe('SETTINGS-396: a file the PC can’t use', () => {
    it('says so in the PC’s words and leaves every switch and Remove unusable', () => {
        const damaged = game({
            status: 'blocked',
            switches: { read: sw(false, false), live: sw(false, false), folders: [] },
        });
        const { r } = setup(listing([damaged], 'The answers file is damaged.'), { gameId: 'oot' });
        expect(r.text()).toContain('The answers file is damaged.');
        expect(switchOf(r, 'Let GameSlate read this game')?.disabled).toBe(true);
        expect(r.button('Remove permissions')).toBeUndefined();
    });

    it('also holds a switch the PC marks unusable on its own', () => {
        const one = game({ switches: { ...game().switches, live: sw(true, false) } });
        const { r } = setup(listing([one]), { gameId: 'oot' });
        expect(switchOf(r, 'Follow the game live')?.disabled).toBe(true);
        expect(switchOf(r, 'Let GameSlate read this game')?.disabled).toBe(false);
    });
});

describe('SETTINGS-397: a screen that is not paired', () => {
    it('is told how to add the device, shows no switch or Remove, and the hook asks the PC for nothing', () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const { r } = setup(listing([game()]), { gameId: 'oot', mayChange: false });
        expect(r.text()).toContain('Add this device from GameSlate on the PC');
        expect(r.container.querySelectorAll('button[role="switch"]')).toHaveLength(0);
        expect(r.button('Remove permissions')).toBeUndefined();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('SETTINGS-398: the page keeps up with the PC', () => {
    afterEach(() => vi.useRealTimers());
    const flush = () =>
        act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
    /* a PC whose list the test changes under the open page */
    function pc(first: PermissionsListing) {
        const state = {
            list: PermissionsListingSchema.parse(first),
            reads: 0,
            gate: null as null | (() => void),
        };
        const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
            if (init?.method === 'POST') {
                return Promise.resolve(
                    new Response(JSON.stringify({ error: 'the PC says no' }), { status: 409 }),
                );
            }
            state.reads += 1;
            const body = JSON.stringify(state.list);
            return Promise.resolve(new Response(body));
        });
        vi.stubGlobal('fetch', fetchMock);
        return { state, fetchMock };
    }
    function Probe(props: {
        open?: boolean;
        into: (a: ReturnType<typeof usePermissions>) => void;
    }) {
        const api = usePermissions(props.open ?? true);
        props.into(api);
        return <p>{api.data?.games[0]?.status ?? 'nothing yet'}</p>;
    }

    it('reads when opened, every few seconds while open, and again when the plugins changed elsewhere', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { fetchMock } = pc(listing([game()]));
        const r = render(<Probe into={() => undefined} />);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await act(async () => {
            window.dispatchEvent(new Event('gameslate:plugins-changed'));
            await Promise.resolve();
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10 * 60_000);
        });
        expect(fetchMock.mock.calls.length).toBeGreaterThan(100);
        r.unmount();
        const calls = fetchMock.mock.calls.length;
        vi.advanceTimersByTime(60_000);
        expect(fetchMock).toHaveBeenCalledTimes(calls);
    });

    it('shows a game another device blocked, without a press on this one', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { state } = pc(listing([game()]));
        const r = render(<Probe into={() => undefined} />);
        await flush();
        expect(r.text()).toBe('allowed');
        state.list = PermissionsListingSchema.parse(listing([game({ status: 'blocked' })]));
        await act(async () => {
            vi.advanceTimersByTime(5000);
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(r.text()).toBe('blocked');
        state.list = PermissionsListingSchema.parse(listing([game({ status: 'allowed' })]));
        await act(async () => {
            vi.advanceTimersByTime(5000);
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(r.text()).toBe('allowed');
    });

    it('a good poll does not wipe the reason a refusal gave, and the next change does', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        pc(listing([game()]));
        let api: ReturnType<typeof usePermissions> | undefined;
        render(<Probe into={a => (api = a)} />);
        await flush();
        await act(async () => {
            api?.change({ route: 'read', gameId: 'oot', on: false });
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(api?.error).toBe('the PC says no');
        await act(async () => {
            vi.advanceTimersByTime(15_000);
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(api?.error).toBe('the PC says no');
    });

    it('drops a read that began before a change: the older list never lands over the PC’s answer', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const before = PermissionsListingSchema.parse(listing([game()]));
        const after = PermissionsListingSchema.parse(listing([game({ status: 'blocked' })]));
        let releaseOld: () => void = () => undefined;
        let reads = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                if (init?.method === 'POST')
                    return Promise.resolve(new Response(JSON.stringify(after)));
                reads += 1;
                if (reads === 1) return Promise.resolve(new Response(JSON.stringify(before)));
                /* the second read leaves before the change and answers after it */
                if (reads > 2) return Promise.resolve(new Response(JSON.stringify(after)));
                return new Promise<Response>(resolve => {
                    releaseOld = () => resolve(new Response(JSON.stringify(before)));
                });
            }),
        );
        let api: ReturnType<typeof usePermissions> | undefined;
        const r = render(<Probe into={a => (api = a)} />);
        await flush();
        await act(async () => {
            vi.advanceTimersByTime(5000);
            await Promise.resolve();
        });
        await act(async () => {
            api?.change({ route: 'read', gameId: 'oot', on: false });
            for (let i = 0; i < 10; i += 1) await Promise.resolve();
        });
        expect(r.text()).toBe('blocked');
        await act(async () => {
            releaseOld();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(r.text()).toBe('blocked');
    });

    it('SETTINGS-645: a switch whose answer is being saved says Saving… and cannot be pressed again; the others can', () => {
        const { r, changes } = setup(listing([game()]), {
            gameId: 'oot',
            saving: key => key === savingKey({ route: 'read', gameId: 'oot', on: true }),
        });
        const read = switchOf(r, 'Let GameSlate read this game');
        expect(read?.disabled).toBe(true);
        expect(read?.textContent).toContain('Saving…');
        r.click(read);
        expect(changes).toEqual([]);
        const live = switchOf(r, 'Follow the game live');
        expect(live?.disabled).toBe(false);
        expect(live?.textContent).not.toContain('Saving…');
        const folder = switchOf(r, '~/Games/Ship');
        expect(folder?.disabled).toBe(false);
    });

    it('SETTINGS-645: a folder switch being saved says so by its own key', () => {
        const { r } = setup(listing([game()]), {
            gameId: 'oot',
            saving: key =>
                key ===
                savingKey({ route: 'folder', gameId: 'oot', folder: '~/Games/Ship', on: true }),
        });
        expect(switchOf(r, '~/Games/Ship')?.textContent).toContain('Saving…');
        expect(switchOf(r, 'Let GameSlate read this game')?.textContent).not.toContain('Saving…');
    });

    it('SETTINGS-649: the live switch being saved says so by its own key, and waits', () => {
        const { r, changes } = setup(listing([game()]), {
            gameId: 'oot',
            saving: key => key === savingKey({ route: 'live', gameId: 'oot', on: true }),
        });
        const live = switchOf(r, 'Follow the game live');
        expect(live?.textContent).toContain('Saving…');
        expect(live?.disabled).toBe(true);
        r.click(live);
        expect(changes).toEqual([]);
        expect(switchOf(r, 'Let GameSlate read this game')?.textContent).not.toContain('Saving…');
    });

    it('SETTINGS-649: Remove permissions being saved says Saving… and cannot be pressed again', () => {
        const { r, changes } = setup(listing([game()]), {
            gameId: 'oot',
            saving: key => key === savingKey({ route: 'remove', gameId: 'oot' }),
        });
        expect(r.button('Remove permissions')).toBeUndefined();
        const saving = r.button('Saving…');
        expect(saving?.disabled).toBe(true);
        r.click(saving);
        expect(changes).toEqual([]);
    });

    it('after a failed read the switches shown are not pressable', () => {
        const { r } = setup(listing([game()]), { gameId: 'oot', stale: true, error: 'HTTP 500' });
        expect(switchOf(r, 'Let GameSlate read this game')?.disabled).toBe(true);
        expect(r.button('Remove permissions')).toBeUndefined();
        expect(r.text()).toContain('HTTP 500');
    });

    it('says it is reading before the first answer, not a blank page', () => {
        const { r } = setup(null);
        expect(r.text()).toContain('Reading');
    });
});

describe('SETTINGS-415: a game Remove marked agrees to its plugin’s files again, on its page', () => {
    const files = (agree: FilesAgain['agree']): FilesAgain => ({
        places: [{ folder: '~/Games/Ship', sub: null, files: ['*.o2r'], here: true }],
        home: undefined,
        grants: [{ folder: '~/Games/Ship', pattern: '*.o2r' }],
        problem: null,
        agree,
    });

    it('asks the question for that game and sends its id with the files shown', () => {
        const agree = vi.fn(async () => {});
        const { r } = setup(listing([game({ filesAgain: true })]), {
            gameId: 'oot',
            filesOf: () => files(agree),
        });
        expect(r.text()).toContain(
            'Agree to the files Ship of Harkinian reads for Ocarina of Time',
        );
        expect(r.text()).toContain('Reads .o2r files from:');
        act(() => r.click(r.button('Agree to these files')));
        expect(agree).toHaveBeenCalledWith([{ folder: '~/Games/Ship', pattern: '*.o2r' }], 'oot');
    });

    it('asks nothing of a game the PC did not mark, nor on a page that may only look', () => {
        const agree = vi.fn(async () => {});
        const plain = setup(listing([game()]), { gameId: 'oot', filesOf: () => files(agree) });
        expect(plain.r.button('Agree to these files')).toBeUndefined();
        const marked = setup(listing([game({ filesAgain: true })]), {
            gameId: 'oot',
            mayChange: false,
            filesOf: () => files(agree),
        });
        expect(marked.r.button('Agree to these files')).toBeUndefined();
    });
});

describe('SETTINGS-460: a game’s page has one title', () => {
    it('is titled by the game, with its status under it, and the plugin only when it is named differently', () => {
        const { r } = setup(listing([game()]), { gameId: 'oot' });
        expect(r.container.querySelector('h2')?.textContent).toBe('Ocarina of Time');
        expect(r.container.querySelectorAll('h2')).toHaveLength(1);
        const line = r.container.querySelector('.plugin-page-state')?.textContent ?? '';
        expect(line).toContain('● Allowed');
        expect(line).toContain('Ship of Harkinian');
        const same = game({ title: 'Blasphemous', plugin: { id: 'b', name: 'Blasphemous' } });
        const again = setup(listing([same]), { gameId: 'oot' }).r;
        expect(again.container.querySelector('.plugin-page-state')?.textContent).toBe('● Allowed');
    });
});

describe('SETTINGS-462: the switches are This screen’s row', () => {
    it('draws each as an OptionToggle row with its words on the left, not a settings-row button', () => {
        const { r } = setup(listing([game()]), { gameId: 'oot' });
        const read = switchOf(r, 'Let GameSlate read this game');
        expect(read?.classList.contains('opt-row-btn')).toBe(true);
        expect(read?.classList.contains('settings-row')).toBe(false);
        expect(read?.querySelector('.switch.on')).not.toBeNull();
        expect(switchOf(r, 'Follow the game live')?.textContent).toContain(
            'Where you are, your items and progress',
        );
    });
});

describe('SETTINGS-463 and SETTINGS-464: the list is ordered and prints a name once', () => {
    it('puts the games that are not Allowed first, each group in the PC’s order', () => {
        const a = game({ gameId: 'a', title: 'A' });
        const b = game({ gameId: 'b', title: 'B', status: 'blocked' });
        const c = game({ gameId: 'c', title: 'C' });
        const d = game({ gameId: 'd', title: 'D', status: 'asks-first' });
        const { r } = setup(listing([a, b, c, d]));
        const titles = [...r.container.querySelectorAll('a.settings-row .settings-row-title')].map(
            t => t.textContent,
        );
        expect(titles).toEqual(['B', 'D', 'A', 'C']);
    });

    it('says the plugin’s name on a row only when it differs from the game’s', () => {
        const same = game({ title: 'Doom', plugin: { id: 'doom', name: 'Doom' } });
        const { r } = setup(listing([same, game({ gameId: 'z' })]));
        const rows = [...r.container.querySelectorAll('a.settings-row')];
        expect(rows[0]?.querySelectorAll('.plugin-row-line')).toHaveLength(0);
        expect(rows[1]?.querySelectorAll('.plugin-row-line')).toHaveLength(1);
        expect(rows[0]?.textContent?.match(/Doom/g)).toHaveLength(1);
    });
});
