import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { usePermissions, type PermissionChange } from '../hooks/usePermissions.js';
import {
    PermissionsListingSchema,
    type GamePermissions,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { permissionCrumbs } from '../settings/permission-crumbs.js';
import { PermissionsPage } from './PermissionsPage.js';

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
    over: { gameId?: string | null; mayChange?: boolean; error?: string | null } = {},
) {
    const changes: PermissionChange[] = [];
    const onGo = vi.fn();
    const r = render(
        <PermissionsPage
            api={{ data, error: over.error ?? null, change: c => changes.push(c) }}
            gameId={over.gameId ?? null}
            mayChange={over.mayChange ?? true}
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
        const { r, onGo } = setup(listing([game(), mm]));
        const rows = [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')];
        expect(rows).toHaveLength(2);
        expect(rows[0]?.textContent).toContain('Ocarina of Time');
        expect(rows[0]?.textContent).toContain('Ship of Harkinian');
        expect(rows[0]?.textContent).toContain('● Allowed');
        expect(rows[0]?.querySelector('[aria-hidden="true"]')?.textContent).toContain('●');
        r.click(rows[1]);
        expect(onGo).toHaveBeenCalledWith('mm');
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

describe('SETTINGS-392: a game’s page', () => {
    it('has the main switch, the live switch and a switch per folder, each with a word', () => {
        const { r } = setup(
            listing([game({ switches: { ...game().switches, live: sw(false) } })]),
            {
                gameId: 'oot',
            },
        );
        expect(switchOf(r, 'Let GameSlate read this game')?.textContent).toContain('● On');
        expect(switchOf(r, 'Follow the game live')?.textContent).toContain('○ Off');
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
        expect(switchOf(r, 'Let GameSlate read this game')?.textContent).toContain('● On');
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

describe('SETTINGS-397: a screen that may only look', () => {
    it('shows the switches as they are, unusable, and no Remove', () => {
        const { r } = setup(listing([game()]), { gameId: 'oot', mayChange: false });
        const switches = r.container.querySelectorAll<HTMLButtonElement>('button[role="switch"]');
        expect(switches.length).toBe(3);
        for (const s of switches) expect(s.disabled).toBe(true);
        expect(switchOf(r, 'Let GameSlate read this game')?.textContent).toContain('● On');
        expect(r.button('Remove permissions')).toBeUndefined();
    });
});

describe('SETTINGS-398: the page reads the PC’s list', () => {
    it('reads when opened and again when the plugins changed elsewhere', async () => {
        const body = PermissionsListingSchema.parse(listing([game()]));
        const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
        vi.stubGlobal('fetch', fetchMock);
        function Harness() {
            usePermissions(true);
            return null;
        }
        render(<Harness />);
        await act(async () => {
            await Promise.resolve();
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await act(async () => {
            window.dispatchEvent(new Event('gameslate:plugins-changed'));
            await Promise.resolve();
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
