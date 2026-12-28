import type { PluginsResponse } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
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

function page(data: PluginsResponse | null, mayChange = true) {
    return render(
        <PermissionsPage
            api={{
                data: mayChange ? listing : null,
                error: null,
                stale: false,
                change: () => undefined,
            }}
            gameId="game-a"
            mayChange={mayChange}
            plugins={data}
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
