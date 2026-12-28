import type {
    InstalledInfo,
    JobStatus,
    PluginPreview,
    PluginsResponse,
    PluginView,
} from '@gameslate/sdk';
import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { prompt } from '../testing/consent.js';
import { consentState } from '../testing/consent.js';
import { PluginsPage, type PluginsPageProps } from './PluginsPage.js';
import { UNPAIRED_NOTE } from './PairingSection.js';

const doomGame: PluginView['games'][number] = {
    id: 'doom',
    title: 'Doom',
    sources: [{ label: 'Steam DOOM + DOOM II', folder: '~/Steam/rerelease', blocked: false }],
    unoffered: [],
    blocked: false,
    maps: { state: 'none' },
};

const plugin: PluginView = {
    id: 'idtech1',
    name: 'idTech 1',
    version: '0.1.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices: false,
    author: null,
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: [],
    files: {
        lines: [{ folder: '~/Steam/rerelease', files: 'every .wad file' }],
        grants: [{ folder: '~/Steam/rerelease', pattern: '*.wad' }],
        accepted: true,
        problem: null,
    },
    games: [doomGame],
};

const job = (over: Partial<JobStatus>): JobStatus => ({
    id: 1,
    gameId: 'doom',
    folder: '~/Steam/rerelease',
    state: 'running',
    total: 33,
    done: 5,
    built: 5,
    upToDate: 0,
    failed: 0,
    current: 'Doom II: MAP05',
    notes: [],
    failures: [],
    ...over,
});

/* These tests were written against the old Plugins card and now run on the live pages (#546):
 * `OnPluginPage` is the Plugins page at the address of the first plugin it lists (its own page),
 * and `PluginsPage` itself is the list. Where a behaviour moved, the test says where it went. */
type OnProps = Omit<PluginsPageProps, 'gameId'> & { gameId?: string | null; at?: string | null };
function OnPluginPage({ at, ...props }: OnProps) {
    /* `at={null}`: the list, not a plugin's page */
    const id = at === undefined ? props.api.data?.plugins[0]?.id : at;
    window.location.hash = id != null ? `#settings/plugins/${id}` : '';
    return <PluginsPage gameId={null} {...props} />;
}
beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

function api(over: Partial<PluginsApi> = {}): PluginsApi {
    return {
        data: {
            plugins: [plugin],
            job: null,
            hidden: [],
            known: [],
            refused: [],
            installError: null,
            switchesProblem: null,
            foldersError: null,
            blocks: { problem: null, games: [], folders: [] },
            reading: [],
        },
        error: null,
        setFeature: vi.fn(async () => {}),
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
        blockGame: vi.fn(async () => {}),
        blockFolder: vi.fn(async () => {}),
        preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
        install: vi.fn(() => Promise.resolve()),
        update: vi.fn(async () => {}),
        installKnown: vi.fn(async () => {}),
        rollback: vi.fn(async () => {}),
        remove: vi.fn(async () => {}),
        setHidden: vi.fn(async () => {}),
        setAutoUpdate: vi.fn(async () => {}),
        acceptFiles: vi.fn(async () => {}),
        answerFolder: vi.fn(async () => {}),
        listPlugins: vi.fn(() => Promise.reject(new Error('not read here'))),
        enableMaps: vi.fn(async () => {}),
        buildAnswer: vi.fn(async () => {}),
        ...over,
    };
}

describe('a plugin page', () => {
    it("starts a build from a folder found on the PC, and flips a plugin's switches", () => {
        const a = api();
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Build maps'));
        expect(a.startJob).toHaveBeenCalledWith('doom', '~/Steam/rerelease');
        r.click(r.button(/Read the live game/));
        expect(a.setFeature).toHaveBeenCalledWith('idtech1', 'live', false);
    });

    describe('SETTINGS-141: the last build failed, from the build record', () => {
        const failedGame: PluginView['games'][number] = {
            ...doomGame,
            sources: [],
            maps: { state: 'none', lastBuildFailed: true },
        };
        const withJob = (running: JobStatus | null) =>
            api({
                data: {
                    ...api().data!,
                    plugins: [{ ...plugin, games: [failedGame] }],
                    job: running,
                },
            });

        it('says so with no job on screen, even with no folder found', () => {
            const r = render(<OnPluginPage mayChange api={withJob(null)} />);
            expect(r.container.textContent).toContain('The last build failed.');
        });

        it('says nothing when the record holds no failure', () => {
            const ok = api({
                data: { ...api().data!, plugins: [{ ...plugin, games: [doomGame] }] },
            });
            const r = render(<OnPluginPage mayChange api={ok} />);
            expect(r.container.textContent).not.toContain('The last build failed');
        });

        it("leaves a failed job's own line, with its reason, the only one", () => {
            const failed = job({ state: 'failed', error: 'the disc was unreadable' });
            const r = render(<OnPluginPage mayChange api={withJob(failed)} />);
            expect(r.container.textContent?.match(/The last build failed/g)).toHaveLength(1);
        });

        it("keeps this game's note when the failed job on screen is another game's", () => {
            const other = job({ gameId: 'heretic', state: 'failed', error: 'no disc' });
            const r = render(<OnPluginPage mayChange api={withJob(other)} />);
            expect(r.container.textContent?.match(/The last build failed/g)).toHaveLength(1);
        });
    });

    it("SETTINGS-53: puts the plugin's Credits dropdown, its notices link inside, on its card", () => {
        const credited: PluginView = {
            ...plugin,
            notices: true,
            credits: [{ name: 'Freedoom project', for: 'the demo levels' }],
        };
        const a = api({
            data: {
                plugins: [credited],
                job: null,
                hidden: [],
                known: [],
                refused: [],
                installError: null,
                switchesProblem: null,
                foldersError: null,
                blocks: { problem: null, games: [], folders: [] },
                reading: [],
            },
        });
        /* the card's dropdown is the plugin's Credits page now (SETTINGS-315) */
        const r = render(<OnPluginPage mayChange api={a} at="idtech1/credits" />);
        const credits = r.container.querySelector('.plugin-page .plugin-credits-list');
        expect(credits?.textContent).toContain('Freedoom project');
        expect(credits?.querySelector('a[href="/api/plugin-notices/idtech1"]')).not.toBeNull();
    });

    it('SETTINGS-09, NOTICE-08: shows a running job with progress and cancel under the name and state, and no second build', () => {
        const a = api({
            data: {
                plugins: [plugin],
                job: job({}),
                hidden: [],
                known: [],
                refused: [],
                installError: null,
                switchesProblem: null,
                foldersError: null,
                blocks: { problem: null, games: [], folders: [] },
                reading: [],
            },
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text()).toContain('Building maps for Doom');
        expect(r.text()).toContain('5 of 33');
        expect(r.text()).toContain('Building 5 of 33: Doom II: MAP05');
        /* NOTICE-08: the job is the first thing after the plugin's name and state */
        const parts = [...(r.container.querySelector('.plugin-page')?.children ?? [])];
        expect(parts.slice(0, 3).map(e => e.className.split(' ')[0])).toEqual([
            'plugin-page-title',
            'plugin-page-state',
            'plugin-busy',
        ]);
        expect(r.container.querySelector('.plugin-busy [role=progressbar]')).not.toBeNull();
        /* the lower bar and the "Building…" button are gone: the row's button waits, as it was */
        expect(r.container.querySelector('.plugin-job-bar')).toBeNull();
        expect(r.button('Building…')).toBeUndefined();
        expect(r.button('Build maps')?.disabled).toBe(true);
        r.click(r.button('Cancel'));
        expect(a.cancelJob).toHaveBeenCalled();
    });

    it("reports a finished job's result and what couldn't be built", () => {
        const done = job({
            state: 'done',
            done: 33,
            built: 32,
            failed: 1,
            notes: ['id1 MAP13: extended nodes (XNOD) is not supported yet'],
        });
        const r = render(
            <OnPluginPage
                mayChange
                api={api({
                    data: {
                        plugins: [plugin],
                        job: done,
                        hidden: [],
                        known: [],
                        refused: [],
                        installError: null,
                        switchesProblem: null,
                        foldersError: null,
                        blocks: { problem: null, games: [], folders: [] },
                        reading: [],
                    },
                })}
            />,
        );
        expect(r.text()).toContain('Done: 32 built, 1 failed');
        expect(r.text()).toContain('XNOD');
        /* the row is free again: its button back, enabled, no spinner */
        expect(r.button('Build maps')?.disabled).toBe(false);
        expect(r.button('Building…')).toBeUndefined();
    });

    it('hides the folders while map building is switched off', () => {
        const off = {
            ...plugin,
            features: { ...plugin.features, assets: { available: true, on: false } },
        };
        const r = render(
            <OnPluginPage
                mayChange
                api={api({
                    data: {
                        plugins: [off],
                        job: null,
                        hidden: [],
                        known: [],
                        refused: [],
                        installError: null,
                        switchesProblem: null,
                        foldersError: null,
                        blocks: { problem: null, games: [], folders: [] },
                        reading: [],
                    },
                })}
            />,
        );
        expect(r.button('Build maps')).toBeUndefined();
    });

    /* Regression, from the card: it followed "a job is running", so it snapped shut, hiding the
     * result, the moment the job finished. On the page: the result is still there. */
    it('keeps the page and shows the result when the job finishes', () => {
        const withJob = (j: JobStatus) => (
            <OnPluginPage
                mayChange
                api={api({
                    data: {
                        plugins: [plugin],
                        job: j,
                        hidden: [],
                        known: [],
                        refused: [],
                        installError: null,
                        switchesProblem: null,
                        foldersError: null,
                        blocks: { problem: null, games: [], folders: [] },
                        reading: [],
                    },
                })}
            />
        );
        const r = render(withJob(job({})));
        const { container } = r;
        const show = (j: JobStatus) => r.rerender(withJob(j));
        expect(container.querySelector('.plugin-page')).not.toBeNull();
        expect(container.textContent).toContain('Building maps for Doom');
        show(job({ state: 'done', done: 33, built: 33 }));
        expect(container.querySelector('.plugin-page')).not.toBeNull();
        expect(container.textContent).toContain('Done: 33 built, 0 failed');
    });
});

describe('a plugin page: which plugin is open', () => {
    const other: PluginView = {
        ...plugin,
        id: 'n64',
        name: 'N64',
        games: [{ ...doomGame, id: 'mk64', title: 'Mario Kart 64' }],
    };
    const both = () =>
        api({
            data: {
                plugins: [other, plugin],
                job: null,
                hidden: [],
                known: [],
                refused: [],
                installError: null,
                switchesProblem: null,
                foldersError: null,
                blocks: { problem: null, games: [], folders: [] },
                reading: [],
            },
        });
    const names = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('a.settings-row .settings-row-title')].map(
            n => n.textContent,
        );

    /* SETTINGS-05's card (first, tagged Playing) is the list's first row with its mark and its page's
     * tag; the list is what shows on arrival (SETTINGS-322, 323; PluginsPage.test.tsx holds the
     * order). "One plugin open at a time" has nothing left to hold: a page is one. */
    it('SETTINGS-05: the playing game plugin is first, tagged Playing, on the list and on its page', () => {
        window.location.hash = '#settings/plugins';
        const r = render(<PluginsPage mayChange api={both()} gameId="doom" />);
        /* SETTINGS-323: arriving shows the list; nothing is opened by itself */
        expect(window.location.hash).toBe('#settings/plugins');
        expect(names(r)).toEqual(['idTech 1', 'N64']);
        expect(r.container.querySelectorAll('.plugin-playing')).toHaveLength(1);
        window.location.hash = '#settings/plugins/idtech1';
        const page = render(<PluginsPage mayChange api={both()} gameId="doom" />);
        expect(page.container.querySelector('.plugin-page .plugin-playing')?.textContent).toBe(
            '▶ Playing',
        );
    });

    it('SETTINGS-50: marks a plugin read by its header only, and says what to do on its page', () => {
        const warning =
            'Reads Mario Kart 64 by its header only: update the plugin to pin the exact image. GameSlate stops loading it at plugin contract 6.';
        const listed = api({ data: data([plugin, { ...other, updateNotices: [warning] }]) });
        const list = render(<OnPluginPage mayChange api={listed} at={null} />);
        const rows = [...list.container.querySelectorAll('a.settings-row')];
        expect(rows.find(a => a.textContent?.includes('N64'))?.textContent).toContain(
            '● Needs an update',
        );
        expect(rows.find(a => a.textContent?.includes('idTech 1'))?.textContent).not.toContain(
            'Needs an update',
        );
        list.unmount();
        const page = render(<OnPluginPage mayChange api={listed} at="n64" />);
        expect(page.container.querySelector('.plugin-page .is-error')?.textContent).toBe(warning);
        page.unmount();
        const idtech = render(<OnPluginPage mayChange api={listed} at="idtech1" />);
        expect(idtech.container.querySelector('.plugin-page .is-error')).toBeNull();
    });

    it('SETTINGS-05: opens no page when no game is played', () => {
        const r = render(<PluginsPage mayChange api={both()} gameId={null} />);
        expect(window.location.hash).toBe('');
        expect(names(r)).toEqual(['idTech 1', 'N64']);
    });
});

describe('known plugins (#36)', () => {
    const known = {
        id: 'n64',
        name: 'Nintendo 64',
        version: '0.158.1',
        games: [{ id: 'mk64', title: 'Mario Kart 64' }],
        permissions: [{ key: 'memory:mk64:a', label: "Read Mario Kart 64's memory while it runs" }],
        files: [],
        sha256: 'c'.repeat(64),
        blocked: null,
    };
    const withKnown = (over: Partial<PluginsApi> = {}, list = [known]) =>
        api({ data: data([], { known: list }), ...over });
    /* the known plugin's own page, where the card's Install now is (SETTINGS-311, 318) */
    const onKnown = (a: PluginsApi, mayChange = true) =>
        render(<OnPluginPage mayChange={mayChange} api={a} at="n64" />);
    it('SETTINGS-89: lists each known plugin with its games, under Not installed', () => {
        const r = render(<OnPluginPage mayChange api={withKnown()} at={null} />);
        expect(r.text()).toContain('Not installed');
        expect(r.text()).toContain('Nintendo 64');
        expect(r.text()).toContain('Mario Kart 64');
    });

    it('SETTINGS-89: says nothing of known plugins when there are none to add', () => {
        const r = render(<OnPluginPage mayChange api={withKnown({}, [])} at={null} />);
        expect(r.text()).not.toContain('Not installed');
    });

    it('SETTINGS-90: Install shows what it may do and asks; nothing is installed until confirmed, and Cancel installs nothing', async () => {
        const a = withKnown();
        const r = onKnown(a);
        await clickAsync(r.button('Install'));
        expect(r.text()).toContain("Read Mario Kart 64's memory while it runs");
        expect(a.installKnown).not.toHaveBeenCalled();
        await clickAsync(r.button('Cancel'));
        expect(a.installKnown).not.toHaveBeenCalled();
        expect(r.text()).not.toContain("Read Mario Kart 64's memory");
    });

    it('SETTINGS-90: confirming installs exactly the version shown, by its sha256', async () => {
        const a = withKnown();
        const r = onKnown(a);
        await clickAsync(r.button('Install'));
        await clickAsync(r.button('Install Nintendo 64'));
        expect(a.installKnown).toHaveBeenCalledWith('n64', known.sha256);
    });

    it('SETTINGS-97: a refused install shows its reason at the plugin', async () => {
        const a = withKnown({
            installKnown: vi.fn(() =>
                Promise.reject(new Error("couldn't fetch the zip (offline)")),
            ),
        });
        const r = onKnown(a);
        await clickAsync(r.button('Install'));
        await clickAsync(r.button('Install Nintendo 64'));
        expect(r.text()).toContain("couldn't fetch the zip (offline)");
    });

    it('SETTINGS-89: with installs off (the record is damaged) no known plugin is offered', () => {
        const a = api({
            data: data([], { known: [known], installError: 'plugin installs are off: damaged' }),
        });
        const r = render(<OnPluginPage mayChange api={a} at={null} />);
        expect(r.text()).not.toContain('Not installed');
        /* nor its page, at its address */
        const page = onKnown(a);
        expect(page.text()).not.toContain('Newest version');
    });

    it('SETTINGS-98: a screen that may not change plugins sees the list and the page without Install', () => {
        const list = render(<OnPluginPage mayChange={false} api={withKnown()} at={null} />);
        expect(list.text()).toContain('Nintendo 64');
        list.unmount();
        const r = onKnown(withKnown(), false);
        expect(r.text()).toContain('Nintendo 64');
        expect([...r.container.querySelectorAll('button')].map(b => b.textContent)).not.toContain(
            'Install',
        );
    });

    it('SETTINGS-95: an index install with a newer pin offers Update to it, asking for what it adds', async () => {
        const a = api({
            data: data([
                {
                    ...plugin,
                    installed: installedInfo({
                        updates: false,
                        index: {
                            version: '0.159.0',
                            sha256: 'd'.repeat(64),
                            wants: [{ key: 'memory:x', label: "Read X's memory while it runs" }],
                            blocked: null,
                        },
                    }),
                },
            ]),
        });
        const r = render(<OnPluginPage mayChange api={a} gameId={plugin.games[0]?.id} />);
        expect(r.text()).toContain('Update to 0.159.0');
        expect(r.text()).toContain("Read X's memory while it runs");
        await clickAsync(r.button('Allow and update'));
        expect(a.installKnown).toHaveBeenCalledWith(plugin.id, 'd'.repeat(64));
    });

    it('SETTINGS-97: a refused update to the pin shows its reason at the plugin', async () => {
        const a = api({
            data: data([
                {
                    ...plugin,
                    installed: installedInfo({
                        updates: false,
                        index: {
                            version: '0.159.0',
                            sha256: 'd'.repeat(64),
                            wants: [],
                            blocked: null,
                        },
                    }),
                },
            ]),
            installKnown: vi.fn(() => Promise.reject(new Error('the download did not match'))),
        });
        const r = render(<OnPluginPage mayChange api={a} gameId={plugin.games[0]?.id} />);
        await clickAsync(r.button('Update'));
        expect(r.text()).toContain('the download did not match');
    });

    it('SETTINGS-94: a URL plugin with a known id says it is not the known plugin', async () => {
        const a = api({
            data: data([]),
            preview: vi.fn(() => Promise.resolve({ ...preview, knownAs: 'Nintendo 64' })),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        type(r.container.querySelector('input[type="url"]'), preview.url);
        await clickAsync(r.button('Look up'));
        expect(r.text()).toContain(
            'Uses the id of the known plugin Nintendo 64; it is not that plugin.',
        );
    });
});

const data = (plugins: PluginView[], over: Partial<PluginsResponse> = {}): PluginsResponse => ({
    plugins,
    job: null,
    hidden: [],
    known: [],
    refused: [],
    installError: null,
    switchesProblem: null,
    foldersError: null,
    blocks: { problem: null, games: [], folders: [] },
    reading: [],
    ...over,
});

/* 2026-12-06: maps built earlier or from the CLI still offered "Build maps"; a tap gave no sign
 * it was taken; a failed tap's reason showed at the top of the section, out of view; and the Build
 * list named games by the manifest's "Your … ROM" label, in manifest order */
describe('a plugin page: building maps', () => {
    const game = (over: Partial<PluginView['games'][number]>): PluginView['games'][number] => ({
        ...doomGame,
        ...over,
    });
    const withGames = (games: PluginView['games'], over: Partial<PluginsResponse> = {}) =>
        api({ data: data([{ ...plugin, games }], over) });
    const builtAt = '2026-12-06T14:02:00.000Z';
    /* two games that share a folder, one of them with a second */
    const alpha = game({
        id: 'alpha',
        title: 'Alpha Game',
        sources: [{ label: 'Your Alpha ROM', folder: '~/a', blocked: false }],
    });
    const beta = game({
        id: 'beta',
        title: 'Beta Game',
        sources: [
            { label: 'Your Beta ROM', folder: '~/a', blocked: false },
            { label: 'Your Beta ROM', folder: '~/b', blocked: false },
        ],
    });
    const rows = (r: ReturnType<typeof render>) => [
        ...r.container.querySelectorAll('.plugin-source-row'),
    ];
    const rowButton = (row: Element | undefined) => row?.querySelector('button') ?? undefined;

    it('SETTINGS-43: says why a folder found on the PC is not offered, beside the others', () => {
        const reason =
            'asks to read ~/ROMs/n64, a link to /run/media/sd/n64: not a game folder (plugins may read …)';
        const sd = game({
            id: 'sd',
            title: 'SD Game',
            sources: [],
            unoffered: [{ folder: '~/ROMs/n64', reason }],
        });
        const r = render(<OnPluginPage mayChange api={withGames([sd, alpha])} />);
        expect(r.text()).toContain(`Not offered: ${reason}`);
        expect(rows(r)).toHaveLength(1);
    });

    it.each([
        [
            { state: 'built', at: builtAt, code: { state: 'current' } } as const,
            'Rebuild maps',
            /^Maps built .+/,
        ],
        [{ state: 'none' } as const, 'Build maps', /^No maps built yet$/],
        [
            { state: 'unknown', reason: 'EACCES: permission denied', code: null } as const,
            'Build maps now',
            /^Can't tell whether maps are built: EACCES: permission denied$/,
        ],
    ])('SETTINGS-09: says whether the maps are built: %j', (maps, button, status) => {
        const r = render(<OnPluginPage mayChange api={withGames([game({ maps })])} />);
        expect(r.button(button)?.disabled).toBe(false);
        const notes = [...r.container.querySelectorAll('.plugin-game .plugin-job-note')];
        const said = notes.filter(n => status.test(n.textContent ?? ''));
        expect(said).toHaveLength(1);
        /* unknown is never shown as not built, and is shown as a problem */
        expect(said[0]?.classList.contains('is-error')).toBe(maps.state === 'unknown');
        if (maps.state !== 'none') expect(r.text()).not.toContain('No maps built yet');
    });

    describe('SETTINGS-45: maps built by other asset code', () => {
        const earlier = { pluginId: 'idtech1', name: 'idTech 1', version: '0.0.9' };
        /* the notes in the game's block, and the one in the attention colour */
        const warnings = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.plugin-game .plugin-job-note.is-error')].map(
                n => n.textContent,
            );
        const older = (builtWith: typeof earlier | null) =>
            ({ state: 'built', at: builtAt, code: { state: 'older', builtWith } }) as const;

        it.each([
            [
                'names the version that built them, in the attention colour, with the rebuild button',
                older(earlier),
                'Maps built with idTech 1 0.0.9, not the installed 0.1.0: rebuild to update them.',
            ],
            [
                'names the other plugin and the installed one when another plugin built them',
                older({ pluginId: 'old', name: 'Old Doom', version: '2.0.0' }),
                'Maps built with Old Doom 2.0.0, not the installed idTech 1 0.1.0: rebuild to update them.',
            ],
            [
                'says a build from before this was recorded is older',
                older(null),
                'Built with an older version: rebuild to get the latest maps.',
            ],
            [
                'says the same of a build from before build times were recorded',
                {
                    state: 'unknown',
                    reason: 'built before build times were recorded',
                    code: { state: 'older', builtWith: null },
                } as const,
                'Built with an older version: rebuild to get the latest maps.',
            ],
        ])('%s', (_, maps, line) => {
            const r = render(<OnPluginPage mayChange api={withGames([game({ maps })])} />);
            expect(warnings(r)).toContain(line);
            expect(r.text().split(line)).toHaveLength(2);
            const button = r.button(/Rebuild maps|Build maps now/);
            expect(button?.disabled).toBe(false);
            /* above the build button */
            const note = [...r.container.querySelectorAll('.plugin-job-note')].find(
                n => n.textContent === line,
            );
            expect(
                button &&
                    note?.compareDocumentPosition(button) === Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBe(true);
        });

        it('shows a game with older or unreadable maps when no folder is found, saying how to build', () => {
            const none = { sources: [], unoffered: [] };
            const hidden = render(<OnPluginPage mayChange api={withGames([game({ ...none })])} />);
            expect(hidden.container.querySelector('.plugin-game')).toBeNull();
            const r = render(
                <OnPluginPage
                    mayChange
                    api={withGames([game({ ...none, maps: older(earlier) })])}
                />,
            );
            expect(warnings(r)).toContain(
                'Maps built with idTech 1 0.0.9, not the installed 0.1.0: rebuild to update them.',
            );
            expect(r.text()).toContain('No game files found in the usual places.');
            /* FILES-19: no folder offered to any game says why once, not "no files" per game */
            const cantTell = render(
                <OnPluginPage
                    mayChange
                    api={withGames([game({ ...none, maps: older(earlier) })], {
                        foldersError: 'Can’t tell',
                    })}
                />,
            );
            expect(cantTell.text()).not.toContain('No game files found');
            /* a record that can't be read is a problem shown there too, not hidden */
            const unreadable = { state: 'unknown', reason: 'EACCES', code: null } as const;
            const u = render(
                <OnPluginPage mayChange api={withGames([game({ ...none, maps: unreadable })])} />,
            );
            expect(warnings(u)).toContain("Can't tell whether maps are built: EACCES");
        });

        it('FILES-32: a game that can build maps but has no folder says which files it looked for and where', () => {
            const none = {
                sources: [],
                unoffered: [],
                lookedFor: [
                    { folder: '~/Games/ShipOfHarkinian', files: 'oot.o2r' },
                    { folder: '~/Downloads/soh', files: 'oot.o2r' },
                ],
            };
            const r = render(<OnPluginPage mayChange api={withGames([game(none)])} />);
            const note = [...r.container.querySelectorAll('.plugin-job-note')].find(n =>
                n.textContent?.startsWith("We couldn't find"),
            );
            expect(note?.textContent).toContain(
                "We couldn't find oot.o2r. Looked in ~/Games/ShipOfHarkinian, ~/Downloads/soh; put it in one of these.",
            );
            /* each folder in an element of its own, so a folder's text can't read as our words */
            expect([...(note?.querySelectorAll('.plugin-looked-folder') ?? [])].length).toBe(2);
            /* not said while the PC can't tell where it may look (FILES-19) */
            const cantTell = render(
                <OnPluginPage
                    mayChange
                    api={withGames([game(none)], { foldersError: 'Can’t tell' })}
                />,
            );
            expect(cantTell.text()).not.toContain("We couldn't find");
        });

        it("FILES-06, FILES-32: the card's folder lines are each drawn once, with and without the not-found note", () => {
            const folders = ['~/Games/ShipOfHarkinian', '~/Downloads/soh', '~/roms/n64'];
            const lines = folders.map(folder => ({ folder, files: 'oot.o2r' }));
            const listed = (r: ReturnType<typeof render>) =>
                [...r.container.querySelectorAll('.plugin-files-folder')].map(f => f.textContent);
            const withLines = (games: PluginView['games']) =>
                api({ data: data([{ ...plugin, files: { ...plugin.files, lines }, games }]) });
            /* no folder offered: the note names the folders as well as the card's lines */
            const noted = render(
                <OnPluginPage
                    mayChange
                    api={withLines([game({ sources: [], unoffered: [], lookedFor: lines })])}
                />,
            );
            expect(noted.text()).toContain("We couldn't find oot.o2r.");
            expect(listed(noted)).toEqual(folders);
            /* a folder offered: no note, the same lines */
            const found = render(<OnPluginPage mayChange api={withLines([game({})])} />);
            expect(listed(found)).toEqual(folders);
        });

        it('FILES-33: the row of a game that can build maps shows with no folder found; one that cannot stays out', () => {
            const none = { sources: [], unoffered: [] };
            const without = render(<OnPluginPage mayChange api={withGames([game(none)])} />);
            expect(without.container.querySelector('.plugin-game')).toBeNull();
            const withFiles = render(
                <OnPluginPage
                    mayChange
                    api={withGames([
                        game({
                            ...none,
                            lookedFor: [{ folder: '~/Games/g', files: 'every .wad file' }],
                        }),
                    ])}
                />,
            );
            expect(withFiles.container.querySelector('.plugin-game')).not.toBeNull();
            expect(withFiles.text()).toContain("We couldn't find every .wad file.");
        });

        it('says nothing more when the maps are current, none are built, or nothing can rebuild them', () => {
            for (const maps of [
                {
                    state: 'built',
                    at: builtAt,
                    code: { state: 'unbuildable', builtWith: earlier },
                } as const,
                { state: 'built', at: builtAt, code: { state: 'current' } } as const,
                { state: 'none' } as const,
            ]) {
                const r = render(<OnPluginPage mayChange api={withGames([game({ maps })])} />);
                expect(warnings(r)).toEqual([]);
                expect(r.text()).not.toMatch(/rebuild to|older version/);
            }
        });
    });

    it('turns the tapped button into a disabled spinner at once', () => {
        const a = api({ startJob: vi.fn(() => new Promise<void>(() => {})) });
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Build maps'));
        const waiting = r.button('Build maps');
        expect(waiting?.disabled).toBe(true);
        expect(r.button('Building…')).toBeUndefined();
        expect(r.container.querySelector('.btn-spinner')).toBeNull();
        expect(a.startJob).toHaveBeenCalledTimes(1);
    });

    it("blocks every game's rows while one start waits for the daemon", () => {
        const a = withGames([alpha, beta]);
        const waiting = api({ ...a, startJob: vi.fn(() => new Promise<void>(() => {})) });
        const r = render(<OnPluginPage mayChange api={waiting} />);
        r.click(rowButton(rows(r)[0]));
        expect(waiting.startJob).toHaveBeenCalledWith('alpha', '~/a');
        expect(rows(r).map(row => rowButton(row)?.textContent)).toEqual([
            'Build maps',
            'Build maps',
            'Build maps',
        ]);
        expect(rows(r).every(row => rowButton(row)?.disabled)).toBe(true);
    });

    it('spins only the running row, not another game on the same folder', () => {
        const running = job({ gameId: 'beta', folder: '~/a' });
        const r = render(
            <OnPluginPage mayChange api={withGames([alpha, beta], { job: running })} />,
        );
        const buttons = rows(r).map(rowButton);
        expect(buttons.map(b => b?.textContent)).toEqual([
            'Build maps',
            'Build maps',
            'Build maps',
        ]);
        expect(buttons.every(b => b?.disabled)).toBe(true);
    });

    it("shows a failed build's reason beside the row that was tapped", async () => {
        const a = withGames([alpha, beta]);
        const failing = api({
            ...a,
            startJob: vi.fn(() => Promise.reject(new Error('a job is already running'))),
        });
        const r = render(<OnPluginPage mayChange api={failing} />);
        await clickAsync(rowButton(rows(r)[1]));
        expect(failing.startJob).toHaveBeenCalledWith('beta', '~/a');
        expect(rows(r)[1]?.querySelector('[role="alert"]')?.textContent).toBe(
            'a job is already running',
        );
        expect(r.container.querySelectorAll('[role="alert"]')).toHaveLength(1);
        expect(r.button('Building…')).toBeUndefined();
    });

    it('drops a refusal once the job changes', async () => {
        const startJob = vi.fn(() => Promise.reject(new Error('a job is already running')));
        const page = (over: Partial<PluginsResponse>) => (
            <OnPluginPage mayChange api={api({ ...withGames([alpha], over), startJob })} />
        );
        const r = render(page({}));
        const { container } = r;
        const show = (over: Partial<PluginsResponse>) => r.rerender(page(over));
        const refuse = async () => {
            await clickAsync(
                container.querySelector<HTMLElement>('.plugin-source-row button') ?? undefined,
            );
            expect(container.querySelector('[role="alert"]')).not.toBeNull();
        };
        await refuse();
        show({ job: job({ gameId: 'other', state: 'done' }) });
        expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    it('MAP-119: a failed build says in the cog that it failed, why, and that the maps shown are the earlier ones', () => {
        const failed = job({
            gameId: 'alpha',
            folder: '~/a',
            state: 'failed',
            total: 34,
            done: 34,
            built: 0,
            failed: 34,
            earlierMaps: true,
            failures: [{ label: 'The Holy Line: picture', error: 'd01z01: a webp image' }],
        });
        const r = render(<OnPluginPage mayChange api={withGames([alpha], { job: failed })} />);
        expect(r.text()).toContain(
            'The last build failed: The Holy Line: picture: d01z01: a webp image (and 33 more). ' +
                'The maps shown are from the earlier build.',
        );
    });

    it('MAP-119: says the maps shown are the earlier ones only where earlier maps are what is shown', () => {
        const failed: Partial<JobStatus> = {
            gameId: 'alpha',
            folder: '~/a',
            state: 'failed',
            total: 34,
            done: 34,
            built: 0,
            failed: 34,
            failures: [{ label: 'Picture', error: 'a webp image' }],
        };
        const text = (over: Partial<JobStatus>) =>
            render(
                <OnPluginPage
                    mayChange
                    api={withGames([alpha], { job: job({ ...failed, ...over }) })}
                />,
            ).text();
        /* a first build: no earlier maps exist */
        expect(text({ earlierMaps: false })).toContain('The last build failed: Picture: a webp');
        expect(text({ earlierMaps: false })).not.toContain('earlier build');
        /* a daemon that does not say */
        expect(text({})).not.toContain('earlier build');
        /* some parts built: what is shown is partly this build's */
        expect(text({ earlierMaps: true, built: 3, failed: 31 })).not.toContain('earlier build');
        expect(text({ earlierMaps: true })).toContain('The maps shown are from the earlier build.');
    });

    it('MAP-119: a failed build with a reason of its own shows that reason once', () => {
        const failed = job({
            gameId: 'alpha',
            folder: '~/a',
            state: 'failed',
            error: 'no builder thread started',
        });
        const r = render(<OnPluginPage mayChange api={withGames([alpha], { job: failed })} />);
        expect(r.text().split('no builder thread started')).toHaveLength(2);
    });

    it('PAIRING-17: offers the PC and a paired device the build, with no word of pairing', () => {
        const r = render(<OnPluginPage mayChange api={withGames([alpha])} />);
        const build = r.container.querySelector<HTMLButtonElement>('.plugin-source-row button');
        expect(build?.disabled).toBe(false);
        expect(r.text()).not.toMatch(/pair/i);
    });

    /* the pairing review (2026-12-18): with no hidden plugin and no running build in the
     * fixture, Show and Cancel were never on screen to be withheld */
    const hiddenPreset: PluginsResponse['hidden'][number] = {
        id: 'n64',
        name: 'Nintendo 64',
        version: '1.0.0',
        files: { ...plugin.files, accepted: true },
    };
    const busy = { job: job({ gameId: 'alpha', folder: '~/a' }), hidden: [hiddenPreset] };

    /* the card's Show is on the list (a hidden plugin is no page), its Cancel on the page */
    it("PAIRING-17: offers the PC and a paired device a hidden plugin's Show and a running build's Cancel", () => {
        const a = withGames([alpha], busy);
        const list = render(<OnPluginPage mayChange api={a} at={null} />);
        expect(list.text()).toContain('Hidden: Nintendo 64 1.0.0');
        list.click(list.button('Show'));
        expect(a.setHidden).toHaveBeenCalledWith('n64', false);
        list.unmount();
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text()).toContain('5 of 33');
        r.click(r.button('Cancel'));
        expect(a.cancelJob).toHaveBeenCalled();
    });

    it('PAIRING-17, SETTINGS-80: offers an unpaired device no build, switch, install, QR scan, Show or Cancel, and says why', () => {
        const api = withGames([alpha], busy);
        const r = render(<OnPluginPage mayChange={false} api={api} />);
        expect(r.text()).toContain(UNPAIRED_NOTE);
        expect(r.container.querySelector('.plugin-source-row button')).toBeNull();
        const switches = [...r.container.querySelectorAll<HTMLButtonElement>('.opt-row-btn')];
        expect(switches.length).toBeGreaterThan(0);
        expect(switches.every(s => s.disabled)).toBe(true);
        /* still shown, only not offered */
        expect(r.text()).toContain('5 of 33');
        expect(r.button('Cancel')).toBeUndefined();
        r.unmount();
        const list = render(<OnPluginPage mayChange={false} api={api} at={null} />);
        expect(list.text()).toContain(UNPAIRED_NOTE);
        expect(list.container.querySelector('.plugin-add')).toBeNull();
        expect(list.container.querySelector('[aria-label="Scan a QR code"]')).toBeNull();
        expect(list.text()).toContain('Hidden: Nintendo 64 1.0.0');
        expect(list.button('Show')).toBeUndefined();
    });

    it('PAIRING-17: while the PC has not said, nothing is offered and nothing is said of pairing', () => {
        const r = render(<OnPluginPage mayChange={undefined} api={withGames([alpha])} />);
        expect(r.container.querySelector('.plugin-source-row button')).toBeNull();
        expect(r.text()).not.toMatch(/pair/i);
    });

    it('SETTINGS-06: names each game by title, sorted, with what to build from once and each folder', () => {
        const r = render(<OnPluginPage mayChange api={withGames([beta, alpha])} />);
        const titles = [...r.container.querySelectorAll('.plugin-game > .sec-kicker')];
        expect(titles.map(t => t.textContent)).toEqual(['Alpha Game', 'Beta Game']);
        const hints = [...r.container.querySelectorAll('.plugin-input-hint')];
        expect(hints.map(h => h.textContent)).toEqual(['Your Alpha ROM', 'Your Beta ROM']);
        const folders = [
            ...r.container.querySelectorAll('.plugin-source-row .plugin-source-folder'),
        ];
        /* a folder is named only where a game has several to tell apart */
        expect(folders.map(f => f.textContent)).toEqual(['~/a', '~/b']);
        expect(rows(r)).toHaveLength(3);
        /* the label is the hint alone, never repeated on the folder rows */
        expect(rows(r).some(row => row.textContent?.includes('ROM'))).toBe(false);
    });
});

const installedInfo = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.com/latest/download/manifest.json',
    updates: true,
    autoUpdate: true,
    previous: null,
    update: null,
    checkError: null,
    index: null,
    ...over,
});

const preview: PluginPreview = {
    url: 'https://example.com/latest/download/manifest.json',
    kind: 'manifest',
    id: 'n64',
    name: 'Nintendo 64',
    version: '1.0.0',
    games: [{ id: 'mk64', title: 'Mario Kart 64' }],
    permissions: [{ key: 'memory:mk64', label: "Read Mario Kart 64's memory while it runs" }],
    files: [{ folder: '~/Games/N64', files: 'every .z64 file' }],
    sha256: 'a'.repeat(64),
    checksum: 'manifest',
    replaces: null,
    knownAs: null,
};

/* sets an input's value the way typing does, so React's onChange sees it */
function type(input: HTMLInputElement | null, value: string) {
    if (!input) throw new Error('no input');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        descriptor?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

/* clicks, then lets the handler's promises settle inside act */
const clickAsync = (el: HTMLElement | undefined) =>
    act(() => {
        if (!el) throw new Error('nothing to click');
        el.click();
        return Promise.resolve();
    });

describe('a plugin page: plugins added by URL', () => {
    it('looks a URL up, shows what the plugin may do, and installs only on confirmation', async () => {
        const a = api({ data: data([]), preview: vi.fn(() => Promise.resolve(preview)) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.button('Look up')?.disabled).toBe(true);
        type(r.container.querySelector('input[type="url"]'), ` ${preview.url} `);
        await clickAsync(r.button('Look up'));
        expect(a.preview).toHaveBeenCalledWith(preview.url);
        expect(a.install).not.toHaveBeenCalled();
        expect(r.text()).toContain('Nintendo 64');
        expect(r.text()).toContain('Games: Mario Kart 64');
        expect(r.text()).toContain("Read Mario Kart 64's memory while it runs");
        const listed = [
            ...r.container.querySelectorAll('.plugin-preview > .plugin-permissions li'),
        ];
        expect(listed.map(li => li.textContent)).toEqual(preview.permissions.map(p => p.label));
        expect(r.text()).toContain('Updates come from this address.');
        await clickAsync(r.button('Install'));
        expect(a.install).toHaveBeenCalledWith(preview.url, preview.sha256);
        expect(r.text()).not.toContain('Games: Mario Kart 64');
    });

    it('says a plain zip without a checksum gets no updates, and cancels', async () => {
        const zip = { ...preview, kind: 'zip' as const, checksum: 'none' as const };
        const a = api({ data: data([]), preview: vi.fn(() => Promise.resolve(zip)) });
        const r = render(<OnPluginPage mayChange api={a} />);
        type(r.container.querySelector('input[type="url"]'), 'https://example.com/p.zip');
        await clickAsync(r.button('Look up'));
        expect(r.text()).toContain('A plain zip: it gets no updates.');
        expect(r.text()).toContain('No checksum is published');
        r.click(r.button('Cancel'));
        expect(r.button('Install')).toBeUndefined();
    });

    it.each([
        [{ version: '0.9.0', preset: true }, 'Replaces the built-in 0.9.0.'],
        [{ version: '0.9.1', preset: false }, 'Replaces the installed 0.9.1.'],
        [null, null],
    ])('says what the plugin replaces: %j', async (replaces, line) => {
        const a = api({
            data: data([]),
            preview: vi.fn(() => Promise.resolve({ ...preview, replaces })),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        type(r.container.querySelector('input[type="url"]'), preview.url);
        await clickAsync(r.button('Look up'));
        const said = [...r.container.querySelectorAll('.plugin-job-note')]
            .map(p => p.textContent ?? '')
            .filter(t => t.startsWith('Replaces'));
        expect(said).toEqual(line ? [line] : []);
    });

    it('asks before an update that wants more, naming what it wants', () => {
        const wants = [{ key: 'memory:b', label: "Read Game B's memory while it runs" }];
        const update = { version: '1.1.0', sha256: 'b'.repeat(64), wants, automatic: false };
        const info = installedInfo({ update: { ...update, waitingForGame: false } });
        const a = api({ data: data([{ ...plugin, installed: info }]) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text()).toContain('Update available: 1.1.0, wants:');
        expect(r.text()).toContain("Read Game B's memory while it runs");
        expect(r.text()).not.toContain('Installs itself');
        r.click(r.button('Allow and update'));
        expect(a.update).toHaveBeenCalledWith('idtech1', 'b'.repeat(64));
    });

    /* Review fix: after a rollback, the version left was shown as installing itself */
    it('says an update installs itself only when the daemon says so', () => {
        const update = {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            wants: [],
            waitingForGame: false,
        };
        const show = (automatic: boolean) =>
            render(
                <OnPluginPage
                    mayChange
                    api={api({
                        data: data([
                            {
                                ...plugin,
                                installed: installedInfo({ update: { ...update, automatic } }),
                            },
                        ]),
                    })}
                />,
            ).text();
        expect(show(true)).toContain('Installs itself shortly.');
        expect(show(false)).not.toContain('Installs itself');
    });

    it('offers no button for an update waiting for the game to close', () => {
        const update = {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            wants: [],
            automatic: true,
            waitingForGame: true,
        };
        const r = render(
            <OnPluginPage
                mayChange
                api={api({ data: data([{ ...plugin, installed: installedInfo({ update }) }]) })}
            />,
        );
        expect(r.text()).toContain('(installs when the game closes)');
        expect(r.button('Update')).toBeUndefined();
    });

    it('rolls back, removes and switches auto-update for an installed plugin', async () => {
        const a = api({
            data: data([{ ...plugin, installed: installedInfo({ previous: '0.9.0' }) }]),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        /* where it came from is a fact of the page (SETTINGS-314), not a line of the controls */
        expect(r.text()).toContain('https://example.com/latest/download/manifest.json');
        expect(r.button(/Hide/)).toBeUndefined();
        await clickAsync(r.button('Go back to 0.9.0'));
        expect(a.rollback).toHaveBeenCalledWith('idtech1');
        /* Remove plugin asks in a popup first (SETTINGS-317) and its one button removes */
        await clickAsync(r.button('Remove plugin'));
        expect(a.remove).not.toHaveBeenCalled();
        await clickAsync(
            r.container.querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger') ??
                undefined,
        );
        expect(a.remove).toHaveBeenCalledWith('idtech1');
        await clickAsync(r.button(/Update automatically/));
        expect(a.setAutoUpdate).toHaveBeenCalledWith('idtech1', false);
    });

    /* Review fix, from the card: a double tap on "Go back" rolled back twice, ending on the
     * version left (SETTINGS-328) */
    it('SETTINGS-328: takes one action at a time, Remove plugin included', () => {
        const a = api({
            data: data([{ ...plugin, installed: installedInfo({ previous: '0.9.0' }) }]),
            rollback: vi.fn(() => new Promise<void>(() => {})),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Go back to 0.9.0'));
        expect(r.button('Go back to 0.9.0')?.disabled).toBe(true);
        expect(r.button('Remove plugin')?.disabled).toBe(true);
        expect(r.button(/Update automatically/)?.disabled).toBe(true);
        expect(a.rollback).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-328: while Remove is being sent nothing else on the page can be changed or removed again', async () => {
        const a = api({
            data: data([{ ...plugin, installed: installedInfo({ previous: '0.9.0' }) }]),
            remove: vi.fn(() => new Promise<void>(() => {})),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        await clickAsync(r.button('Remove plugin'));
        await clickAsync(
            r.container.querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger') ??
                undefined,
        );
        expect(a.remove).toHaveBeenCalledTimes(1);
        expect(r.button('Go back to 0.9.0')?.disabled).toBe(true);
        expect(r.button(/Update automatically/)?.disabled).toBe(true);
        expect(r.button('Remove plugin')?.disabled).toBe(true);
    });

    it('SETTINGS-314: the address a plugin was added from is read only by a screen that may change plugins', () => {
        const url = 'https://x.example/m.json?token=abc';
        const installed = installedInfo({ url });
        const withUrl = api({ data: data([{ ...plugin, installed }]) });
        const owner = render(<OnPluginPage mayChange api={withUrl} />);
        expect(owner.text()).toContain(url);
        owner.unmount();
        const visitor = render(<OnPluginPage mayChange={false} api={withUrl} />);
        expect(visitor.container.innerHTML).not.toContain('token');
        expect(visitor.container.innerHTML).not.toContain('x.example');
        expect(visitor.text()).toContain('Added by link');
    });

    it('shows why a look-up failed, beside the field', async () => {
        const a = api({
            data: data([]),
            preview: vi.fn(() => Promise.reject(new Error('only https URLs are fetched'))),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        type(r.container.querySelector('input[type="url"]'), 'http://example.com/m.json');
        await clickAsync(r.button('Look up'));
        expect(r.text()).toContain('only https URLs are fetched');
        expect(r.button('Install')).toBeUndefined();
    });

    it('hides a preset (no remove) and shows a hidden one again', () => {
        const hidden = [
            {
                id: 'n64',
                name: 'Nintendo 64',
                version: '0.43.0',
                files: { lines: [], grants: [], accepted: true, problem: null },
            },
        ];
        const a = api({ data: data([plugin], { hidden }) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.button('Remove plugin')).toBeUndefined();
        r.click(r.button('Hide (built in)'));
        expect(a.setHidden).toHaveBeenCalledWith('idtech1', true);
        /* the hidden ones are listed on the list, where Show is */
        const list = render(<OnPluginPage mayChange api={a} at={null} />);
        expect(list.text()).toContain('Hidden: Nintendo 64 0.43.0');
        list.click(list.button('Show'));
        expect(a.setHidden).toHaveBeenCalledWith('n64', false);
    });

    it("FILES-11: Show asks about a hidden plugin's files first; Cancel leaves it hidden", async () => {
        const grants = [{ folder: '~/ROMs/n64', pattern: '*.z64' }];
        const hidden = [
            {
                id: 'n64',
                name: 'Nintendo 64',
                version: '0.43.0',
                files: {
                    lines: [{ folder: '~/ROMs/n64', files: 'every .z64 file' }],
                    grants,
                    accepted: false,
                    problem: null,
                },
            },
        ];
        const a = api({ data: data([plugin], { hidden }) });
        const r = render(<OnPluginPage api={a} mayChange at={null} />);
        r.click(r.button('Show'));
        expect(a.setHidden).not.toHaveBeenCalled();
        expect(r.text()).toContain('~/ROMs/n64: every .z64 file');
        r.click(r.button('Cancel'));
        expect(a.acceptFiles).not.toHaveBeenCalled();
        expect(a.setHidden).not.toHaveBeenCalled();
        r.click(r.button('Show'));
        await clickAsync(r.button('Allow'));
        expect(a.acceptFiles).toHaveBeenCalledWith('n64', grants);
        expect(a.setHidden).toHaveBeenCalledWith('n64', false);
    });

    describe('the folder the game runs from', () => {
        const found = {
            id: 'offer-1',
            folder: '~/Apps/doom-port',
            lines: [{ folder: '~/Apps/doom-port', files: 'every .wad file' }],
        };
        const lookedFor = [{ folder: '~/Steam/rerelease', files: 'every .wad file' }];
        const withFound = (over: Partial<PluginView['games'][number]> = {}) =>
            plugin.games.map(g => ({ ...g, found, ...over }));

        it("SETTINGS-620: the offer lists only the found folder's files, never the plugin's other folders", () => {
            const other = { folder: '~/Games/mm', files: 'every .z64 file' };
            const wide = {
                ...plugin,
                files: { ...plugin.files, lines: [...plugin.files.lines, other] },
                games: withFound({ lookedFor }),
            };
            const r = render(<OnPluginPage api={api({ data: data([wide]) })} mayChange />);
            const offer = r.button('Use this folder')?.closest('.plugin-source-row');
            expect(offer?.textContent).toContain('~/Apps/doom-port: every .wad file');
            expect(offer?.textContent).not.toContain('~/Games/mm');
            expect(offer?.textContent).not.toContain('~/Steam/rerelease');
            expect(offer?.querySelectorAll('li')).toHaveLength(1);
        });

        it("SETTINGS-620: the offer says the one line the PC sends for the found folder, whole, not joined from the game's locations", () => {
            const files = 'every .z64 file; in its mods folder: every .o2r file, every .otr file';
            const games = withFound({
                found: { ...found, lines: [{ folder: found.folder, files }] },
                lookedFor: [
                    { folder: '~/Games/a', files: 'every .z64 file' },
                    { folder: '~/Games/b', files: 'in its mods folder: every .o2r file' },
                ],
            });
            const r = render(
                <OnPluginPage api={api({ data: data([{ ...plugin, games }]) })} mayChange />,
            );
            const offer = r.button('Use this folder')?.closest('.plugin-source-row');
            const items = [...(offer?.querySelectorAll('li') ?? [])];
            expect(items.map(li => li.textContent)).toEqual([`~/Apps/doom-port: ${files}`]);
        });

        it('GAMEDIR-07, GAMEDIR-31: shows the folder and the files read before anything is read, and posts nothing', () => {
            const games = withFound({ lookedFor });
            const a = api({ data: data([{ ...plugin, games }]) });
            const r = render(<OnPluginPage api={a} mayChange />);
            expect(r.text()).toContain('Found a folder for Doom: ~/Apps/doom-port');
            expect(r.text()).toContain('every .wad file');
            expect(r.text()).toContain('GameSlate remembers this folder for Doom.');
            expect(r.button('Use this folder')).toBeTruthy();
            expect(a.answerFolder).not.toHaveBeenCalled();
        });

        it('GAMEDIR-08: "Use this folder" and "Not this one" send the offer shown, never a path', async () => {
            const a = api({ data: data([{ ...plugin, games: withFound() }]) });
            const r = render(<OnPluginPage api={a} mayChange />);
            await clickAsync(r.button('Use this folder'));
            expect(a.answerFolder).toHaveBeenLastCalledWith('doom', 'offer-1', true);
            await clickAsync(r.button('Not this one'));
            expect(a.answerFolder).toHaveBeenLastCalledWith('doom', 'offer-1', false);
        });

        it('GAMEDIR-07: "No game files found" is not said above the offer, only without one', () => {
            const none = { sources: [], unoffered: [] };
            const offered = render(
                <OnPluginPage
                    mayChange
                    api={api({ data: data([{ ...plugin, games: withFound(none) }]) })}
                />,
            );
            expect(offered.text()).toContain('Use this folder');
            expect(offered.text()).not.toContain('No game files found');
            const without = render(
                <OnPluginPage
                    mayChange
                    api={api({
                        data: data([
                            {
                                ...plugin,
                                games: withFound({
                                    ...none,
                                    found: null,
                                    maps: { state: 'unknown', reason: 'EACCES', code: null },
                                }),
                            },
                        ]),
                    })}
                />,
            );
            expect(without.text()).toContain('No game files found');
            /* a viewer is shown no offer, so it is still told how to build */
            const viewer = render(
                <OnPluginPage
                    mayChange={false}
                    api={api({ data: data([{ ...plugin, games: withFound(none) }]) })}
                />,
            );
            expect(viewer.text()).toContain('No game files found');
        });

        it("GAMEDIR-08: the daemon's refusal is said, and a device that may not change anything isn't asked", async () => {
            const a = api({
                data: data([{ ...plugin, games: withFound() }]),
                answerFolder: vi.fn(() =>
                    Promise.reject(new Error('that folder is no longer the one offered')),
                ),
            });
            const r = render(<OnPluginPage api={a} mayChange />);
            await clickAsync(r.button('Use this folder'));
            expect(r.text()).toContain('that folder is no longer the one offered');
            const viewer = render(<OnPluginPage api={a} mayChange={false} />);
            expect(viewer.text()).not.toContain('Use this folder');
        });

        it('GAMEDIR-07: an agreed folder is named as shown, not by the name that carries no path', () => {
            const games = plugin.games.map(g => ({
                ...g,
                sources: [
                    ...g.sources,
                    {
                        label: 'Port',
                        folder: '@0123456789abcdef',
                        shown: '~/Apps/doom-port',
                        blocked: false,
                    },
                ],
            }));
            const r = render(
                <OnPluginPage api={api({ data: data([{ ...plugin, games }]) })} mayChange />,
            );
            expect(r.text()).toContain('~/Apps/doom-port');
            expect(r.text()).not.toContain('@0123456789abcdef');
        });
    });

    /* Review fix: a plugin the daemon refused showed only in the journal */
    it('lists the plugins the daemon refused, with the reason', () => {
        const refused = [
            { name: 'pd', version: '0.2.0', reason: 'n64 already provides perfect-dark' },
            { name: 'broken', version: null, reason: 'invalid manifest: id Required' },
        ];
        const r = render(
            <OnPluginPage at={null} mayChange api={api({ data: data([plugin], { refused }) })} />,
        );
        expect(r.text()).toContain('Not loaded: pd 0.2.0: n64 already provides perfect-dark');
        expect(r.text()).toContain('Not loaded: broken: invalid manifest: id Required');
    });

    it('FILES-19: says once, above the plugins, why no folder is offered for map builds', () => {
        const why =
            "Can't tell where Windows keeps your own files, so no folder is offered for map builds: it took too long";
        const r = render(
            <OnPluginPage mayChange api={api({ data: data([plugin], { foldersError: why }) })} />,
        );
        expect(r.text().split(why)).toHaveLength(2);
        expect(
            render(<OnPluginPage mayChange api={api({ data: data([plugin]) })} />).text(),
        ).not.toContain("Can't tell");
    });

    it("says why plugins can't be added while the install record is damaged", () => {
        const a = api({ data: data([], { installError: 'installed.json is damaged' }) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text()).toContain('installed.json is damaged');
        expect(r.button('Look up')).toBeUndefined();
        /* whether a plugin is built in or added is unknown: neither set of controls */
        const both = render(
            <OnPluginPage
                mayChange
                api={api({ data: data([plugin], { installError: 'damaged' }) })}
            />,
        );
        expect(both.button(/Hide/)).toBeUndefined();
        expect(both.button('Remove')).toBeUndefined();
    });
});

describe('a plugin page: the files a plugin reads', () => {
    const files = {
        lines: [{ folder: '~/Steam/rerelease', files: 'every .wad file' }],
        grants: [{ folder: '~/Steam/rerelease', pattern: '*.wad' }],
        accepted: false,
        problem: null,
    };
    const unaccepted: PluginView = { ...plugin, files };

    it('FILES-06, FILES-11: the card lists the lines under its map switch, the folder apart', () => {
        const r = render(<OnPluginPage api={api()} mayChange />);
        expect(r.text()).toContain('Read, to build maps, from these folders:');
        const folder = r.container.querySelector('.plugin-files-folder');
        expect(folder?.textContent).toBe('~/Steam/rerelease');
        expect(folder?.parentElement?.textContent).toBe('~/Steam/rerelease: every .wad file');
    });

    it('FILES-09: the build button reads Review files; Allow sends the grants shown, then builds', async () => {
        const a = api({ data: data([unaccepted]) });
        const r = render(<OnPluginPage api={a} mayChange />);
        expect(r.button('Build maps')).toBeUndefined();
        r.click(r.button('Review files'));
        expect(a.startJob).not.toHaveBeenCalled();
        expect(r.text()).toContain('~/Steam/rerelease: every .wad file');
        await clickAsync(r.button('Allow and build'));
        expect(a.acceptFiles).toHaveBeenCalledWith('idtech1', files.grants);
        expect(a.startJob).toHaveBeenCalledWith('doom', '~/Steam/rerelease');
    });

    it('FILES-11: a page that may not change plugins shows the lines and asks nothing', () => {
        const a = api({ data: data([unaccepted]) });
        const r = render(<OnPluginPage api={a} mayChange={false} />);
        expect(r.text()).toContain('~/Steam/rerelease: every .wad file');
        expect(r.button('Review files')).toBeUndefined();
        expect(r.button('Allow')).toBeUndefined();
    });

    it('FILES-09: Cancel sends nothing and builds nothing', () => {
        const a = api({ data: data([unaccepted]) });
        const r = render(<OnPluginPage api={a} mayChange />);
        r.click(r.button('Review files'));
        r.click(r.button('Cancel'));
        expect(a.acceptFiles).not.toHaveBeenCalled();
        expect(a.startJob).not.toHaveBeenCalled();
        expect(r.button('Allow and build')).toBeUndefined();
    });

    it('FILES-08: a refused yes is said at the ask, and nothing builds', async () => {
        const a = api({
            data: data([unaccepted]),
            acceptFiles: vi.fn(() =>
                Promise.reject(new Error('This plugin changed: look at its files again')),
            ),
        });
        const r = render(<OnPluginPage api={a} mayChange />);
        r.click(r.button('Review files'));
        await clickAsync(r.button('Allow and build'));
        expect(r.text()).toContain('This plugin changed: look at its files again');
        expect(a.startJob).not.toHaveBeenCalled();
    });

    it('FILES-11: turning map building on asks first; off never asks', async () => {
        const off: PluginView = {
            ...unaccepted,
            features: { ...plugin.features, assets: { available: true, on: false } },
        };
        const a = api({ data: data([off]) });
        const r = render(<OnPluginPage api={a} mayChange />);
        r.click(r.button(/Build maps from your game files/));
        expect(a.setFeature).not.toHaveBeenCalled();
        await clickAsync(r.button('Allow'));
        expect(a.acceptFiles).toHaveBeenCalledWith('idtech1', files.grants);
        expect(a.setFeature).toHaveBeenCalledWith('idtech1', 'assets', true);

        const on = api({ data: data([unaccepted]) });
        const r2 = render(<OnPluginPage api={on} mayChange />);
        r2.click(r2.button(/Build maps from your game files/));
        expect(on.setFeature).toHaveBeenCalledWith('idtech1', 'assets', false);
        expect(on.acceptFiles).not.toHaveBeenCalled();
    });

    it("FILES-07: a record that can't be read is said, on the card and in place of the yes", () => {
        const damaged: PluginView = {
            ...plugin,
            files: {
                ...files,
                problem: "Can't read the files you allowed plugins to read: damaged",
            },
        };
        const a = api({ data: data([damaged]) });
        const r = render(<OnPluginPage api={a} mayChange />);
        expect(r.text()).toContain("Can't read the files you allowed plugins to read: damaged");
        r.click(r.button('Review files'));
        expect(r.button('Allow and build')).toBeUndefined();
        expect(a.acceptFiles).not.toHaveBeenCalled();
    });

    it('FILES-10: the install preview lists the files with what the plugin may do', async () => {
        const a = api({ preview: vi.fn(() => Promise.resolve(preview)) });
        const r = render(<OnPluginPage at={null} api={a} mayChange />);
        type(r.container.querySelector('input[type="url"]'), 'https://example.com/m.json');
        await clickAsync(r.button('Look up'));
        expect(r.text()).toContain('~/Games/N64: every .z64 file');
    });
});

describe('what GameSlate reads (#25)', () => {
    const data = (over: Partial<PluginsResponse>, p: PluginView = plugin): PluginsResponse => ({
        plugins: [p],
        job: null,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        switchesProblem: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
        ...over,
    });
    const first = <T,>(items: T[]): T => {
        const item = items[0];
        if (item === undefined) throw new Error('empty');
        return item;
    };

    it("SETTINGS-71: says GameSlate isn't reading a game, or lists each game with its program, build, way and plugin", () => {
        expect(render(<OnPluginPage at={null} mayChange api={api()} />).text()).toContain(
            'Reading now' + "GameSlate isn't reading a game.",
        );
        const reading = [
            {
                gameId: 'doom',
                game: 'Doom',
                known: true,
                program: 'dsda-doom',
                pid: 4123,
                build: '1.1.2',
                how: 'launch wrapper' as const,
                plugin: { name: 'idTech 1', version: '0.1.0' },
                since: '2026-12-20T14:02:00.000Z',
            },
        ];
        const text = render(
            <OnPluginPage at={null} mayChange api={api({ data: data({ reading }) })} />,
        ).text();
        expect(text).toContain(
            'Doom · dsda-doom (process 4123) · build 1.1.2 · launch wrapper · idTech 1 0.1.0 · since',
        );
        expect(text).not.toContain("isn't reading a game");
    });

    it('SETTINGS-71: a game read with no reader record shows as reading, program unknown', () => {
        const reading = [
            {
                gameId: 'doom',
                game: 'Doom',
                known: false,
                program: null,
                pid: null,
                build: null,
                how: null,
                plugin: null,
                since: null,
            },
        ];
        const text = render(
            <OnPluginPage at={null} mayChange api={api({ data: data({ reading }) })} />,
        ).text();
        expect(text).toContain('Doom · reading, program unknown');
        expect(text).not.toContain("isn't reading a game");
    });

    it("SETTINGS-106: Never read lists the core's fixed programs by kind, on a device that may not change anything too", () => {
        for (const mayChange of [true, false]) {
            const text = render(
                <OnPluginPage at={null} mayChange={mayChange} api={api()} />,
            ).text();
            expect(text).toContain('Never read');
            expect(text).toContain(
                'Browsers: Firefox, Chrome, Chromium, Edge, Brave, Opera, Vivaldi, Safari, LibreWolf, Waterfox, Floorp',
            );
            expect(text).toContain(
                'Password managers, keyrings and key agents: KeePass, KeePassXC, Bitwarden, 1Password',
            );
            expect(text).toContain(
                "Steam's client: steam, steamwebhelper, steam.exe, steamservice.exe",
            );
            expect(text).toContain(
                'Chat apps: Discord, Vesktop, Slack, Telegram, Signal, Element, Teams, Zoom',
            );
            expect(text).toContain('Mail: Thunderbird');
            expect(text).toContain('GameSlate itself: GameSlate');
        }
    });

    it('SETTINGS-106: Never read sits in a plugin card (dark plate), never bare on the gold page', () => {
        const s = render(<OnPluginPage at={null} mayChange api={api()} />);
        const list = s.container.querySelector('.never-read');
        expect(list?.textContent).toContain('Never read');
        expect(list?.classList.contains('plugin-block')).toBe(true);
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const card = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].find(
            ([, sel]) => sel?.trim() === '.settings-page .plugin-block',
        );
        expect(card?.[2]).toMatch(/background:\s*var\(--surface\)/);
    });

    it('SETTINGS-106: it has no control, and holds no plugin or process text', () => {
        const p: PluginView = { ...plugin, mayRead: ['Read doom.exe'] };
        const reading = [
            {
                gameId: 'doom',
                game: 'Doom',
                known: true,
                program: 'dsda-doom',
                pid: 4123,
                build: null,
                how: 'launch wrapper' as const,
                plugin: { name: 'idTech 1', version: '0.1.0' },
                since: null,
            },
        ];
        const r = render(
            <OnPluginPage at={null} mayChange api={api({ data: data({ reading }, p) })} />,
        );
        const block = r.container.querySelector('.never-read');
        expect(block).not.toBeNull();
        expect(block?.querySelector('button, input')).toBeNull();
        expect(block?.textContent).not.toMatch(/dsda-doom|4123|idTech|doom\.exe/);
    });

    it("SETTINGS-72: lists what the plugin may read in the core's lines, as text", () => {
        const p: PluginView = { ...plugin, mayRead: ['Read <b>the memory</b> of doom.exe'] };
        const r = render(<OnPluginPage mayChange api={api({ data: data({}, p) })} />);
        expect(r.text()).toContain('May readRead <b>the memory</b> of doom.exe');
        expect(r.container.querySelector('b')).toBeNull();
    });

    it('SETTINGS-73, 75: a game has Block reading, and once blocked Allow reading with why it is not read', () => {
        const a = api();
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Block reading'));
        expect(a.blockGame).toHaveBeenCalledWith('doom', true);
        const blocked: PluginView = {
            ...plugin,
            games: [{ ...first(plugin.games), blocked: true }],
        };
        const b = api({ data: data({}, blocked) });
        const rb = render(<OnPluginPage mayChange api={b} />);
        expect(rb.text()).toContain('Not read: blocked in Settings');
        rb.click(rb.button('Allow reading'));
        expect(b.blockGame).toHaveBeenCalledWith('doom', false);
    });

    it('SETTINGS-76: a folder has Block folder; a blocked one says Blocked, offers Allow folder and no Build', () => {
        const a = api();
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Block folder'));
        expect(a.blockFolder).toHaveBeenCalledWith('~/Steam/rerelease', true);
        const game = first(plugin.games);
        const blocked: PluginView = {
            ...plugin,
            games: [
                {
                    ...game,
                    sources: game.sources.map(s => ({ ...s, blocked: true })),
                },
            ],
        };
        const b = api({ data: data({}, blocked) });
        const rb = render(<OnPluginPage mayChange api={b} />);
        expect(rb.text()).toContain('Blocked');
        expect([...rb.container.querySelectorAll('button')].map(b => b.textContent)).not.toContain(
            'Build maps',
        );
        rb.click(rb.button('Allow folder'));
        expect(b.blockFolder).toHaveBeenCalledWith('~/Steam/rerelease', false);
    });

    it('SETTINGS-77: a screen that may not change things sees no Block button', () => {
        const r = render(<OnPluginPage mayChange={false} api={api()} />);
        expect(r.container.textContent).not.toContain('Block reading');
        expect(r.container.textContent).not.toContain('Block folder');
    });

    it('SETTINGS-77: a screen that may not change things sees no Allow button either', () => {
        const r = render(
            <OnPluginPage
                at={null}
                mayChange={false}
                api={api({
                    data: data({
                        blocks: { problem: null, games: ['gone'], folders: ['~/Games/gone'] },
                    }),
                })}
            />,
        );
        expect(r.text()).toContain('Blocked, not offered now');
        expect(r.container.querySelectorAll('button[aria-label^="Allow"]')).toHaveLength(0);
    });

    it('SETTINGS-78: a damaged block file is said, with that nothing is read', () => {
        const text = render(
            <OnPluginPage
                at={null}
                mayChange
                api={api({
                    data: data({
                        blocks: {
                            problem: "Can't read what you blocked GameSlate from reading: damaged",
                            games: [],
                            folders: [],
                        },
                    }),
                })}
            />,
        ).text();
        expect(text).toContain("Can't read what you blocked GameSlate from reading: damaged");
        expect(text).toContain('reads no game');
    });

    it('SETTINGS-79: a block on what no plugin offers now is listed with Allow', () => {
        const a = api({
            data: data({ blocks: { problem: null, games: ['gone'], folders: ['~/Games/gone'] } }),
        });
        const r = render(<OnPluginPage at={null} mayChange api={a} />);
        expect(r.text()).toContain('Blocked, not offered now');
        const game = r.container.querySelector<HTMLButtonElement>(
            'button[aria-label="Allow gone"]',
        );
        const folder = [...r.container.querySelectorAll<HTMLButtonElement>('button')].find(
            b => b.getAttribute('aria-label') === 'Allow ~/Games/gone',
        );
        expect(folder).toBeDefined();
        game?.click();
        folder?.click();
        expect(a.blockGame).toHaveBeenCalledWith('gone', false);
        expect(a.blockFolder).toHaveBeenCalledWith('~/Games/gone', false);
    });

    it('SETTINGS-174: every question is at the top of the Plugins page, above the cards, answered from there', () => {
        vi.useFakeTimers();
        const answer = vi.fn(async () => {});
        const mine = prompt({
            plugin: { id: 'idtech1', name: 'idTech 1', version: '0.1.0' },
            game: { id: 'doom', name: 'Doom' },
        });
        const other = prompt({
            promptId: 'p2',
            plugin: { id: 'nope', name: 'Nope', version: '1' },
        });
        const r = render(
            <OnPluginPage
                at={null}
                mayChange
                api={api()}
                consent={consentState({ prompts: [mine, other] })}
                onAnswerConsent={answer}
            />,
        );
        /* none inside a card, whatever its plugin */
        expect(r.container.querySelectorAll('.plugin-block .consent-dialog')).toHaveLength(0);
        const dialogs = [...r.container.querySelectorAll('.consent-dialog')];
        expect(dialogs).toHaveLength(2);
        /* before the first card in the page's order */
        const card = r.container.querySelector('.plugin-block');
        for (const d of dialogs)
            expect(
                d.compareDocumentPosition(card as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
        act(() => void vi.advanceTimersByTime(700));
        r.click(r.button('Allow'));
        expect(answer).toHaveBeenCalledWith('p1', 'allow');
    });

    describe('SETTINGS-176: no answer is taken for a moment after a question appears or moves', () => {
        afterEach(() => vi.useRealTimers());
        const q = (id: string, plugin: string) =>
            prompt({ promptId: id, plugin: { id: plugin, name: plugin, version: '1' } });
        const mount = (prompts: ReturnType<typeof q>[], answer = vi.fn(async () => {})) => {
            const at = (ps: typeof prompts) => (
                <OnPluginPage
                    mayChange
                    api={api()}
                    consent={consentState({ prompts: ps })}
                    onAnswerConsent={answer}
                />
            );
            const r = render(at(prompts));
            return { r, answer, show: (ps: typeof prompts) => r.rerender(at(ps)) };
        };
        const allowTap = (r: ReturnType<typeof render>) => {
            const b = r.container.querySelector<HTMLButtonElement>('.consent-dialog button');
            b?.click();
        };

        it('SETTINGS-176: a tap on the second question taken for the first one answered is not an answer', () => {
            vi.useFakeTimers();
            const { r, answer, show } = mount([q('q1', 'a'), q('q2', 'b')]);
            act(() => void vi.advanceTimersByTime(700));
            allowTap(r);
            expect(answer).toHaveBeenCalledTimes(1);
            expect(answer).toHaveBeenLastCalledWith('q1', 'allow');
            show([q('q2', 'b')]);
            vi.advanceTimersByTime(200);
            allowTap(r);
            expect(answer).toHaveBeenCalledTimes(1);
            act(() => void vi.advanceTimersByTime(600));
            allowTap(r);
            expect(answer).toHaveBeenLastCalledWith('q2', 'allow');
        });

        it('SETTINGS-176: a question arriving over a card the player is tapping takes no answer from that tap', () => {
            vi.useFakeTimers();
            const { r, answer, show } = mount([]);
            show([q('q1', 'a')]);
            allowTap(r);
            expect(answer).not.toHaveBeenCalled();
            act(() => void vi.advanceTimersByTime(700));
            allowTap(r);
            expect(answer).toHaveBeenCalledWith('q1', 'allow');
        });

        it('SETTINGS-176: a page opened on a question takes no answer at once either', () => {
            vi.useFakeTimers();
            const { r, answer } = mount([q('q1', 'a')]);
            allowTap(r);
            expect(answer).not.toHaveBeenCalled();
        });
    });

    describe("SETTINGS-174: the banner's link brings the question into view, and nothing else scrolls the page", () => {
        const scrolled: string[] = [];
        const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
        afterEach(() => {
            if (had) Object.defineProperty(Element.prototype, 'scrollIntoView', had);
            else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
            scrolled.length = 0;
        });
        const mount = () => {
            Object.defineProperty(Element.prototype, 'scrollIntoView', {
                configurable: true,
                value(this: Element) {
                    scrolled.push(
                        this.getAttribute('data-consent-plugin') ??
                            (this.classList.contains('plugin-block') ? 'card' : 'other'),
                    );
                },
            });
            const two = [
                prompt({
                    promptId: 'q1',
                    plugin: { id: 'idtech1', name: 'idTech 1', version: '1' },
                }),
                prompt({ promptId: 'q2', plugin: { id: 'b', name: 'B', version: '1' } }),
            ];
            const data = {
                ...(api().data as PluginsResponse),
                plugins: [plugin, { ...plugin, id: 'b', name: 'B', games: [] }],
            };
            const at = (prompts: typeof two, seq: number) => (
                <OnPluginPage
                    mayChange
                    api={api({ data })}
                    gameId="doom"
                    consent={consentState({ prompts })}
                    focusPluginId="b"
                    focusSeq={seq}
                />
            );
            const r = render(at(two, 1));
            return { r, two, at };
        };

        it("SETTINGS-174: each press of the link scrolls to that plugin's question, also with Plugins already open", () => {
            const { r, two, at } = mount();
            expect(scrolled).toContain('b');
            const before = scrolled.filter(s => s === 'b').length;
            r.rerender(at(two, 2));
            expect(scrolled.filter(s => s === 'b')).toHaveLength(before + 1);
        });

        it('SETTINGS-174: the last question going (answered elsewhere) scrolls nothing', () => {
            const { r, two, at } = mount();
            scrolled.length = 0;
            r.rerender(at([two[0] as (typeof two)[number]], 1));
            r.rerender(at([], 1));
            expect(scrolled).toEqual([]);
        });
    });

    /* the card opened by the link is the plugin's page (SETTINGS-324, through SettingsPage in
     * SettingsPage.test.tsx); here at Plugins' own level: over the playing one, the list loading
     * after, and again on a second tap once the player went back to the list */
    it("SETTINGS-115: a pause's link opens that plugin's page, over the playing one, even when the list loads after, and again on a second tap", async () => {
        window.location.hash = '#settings/plugins';
        const loaded = api({
            data: {
                ...(api().data as PluginsResponse),
                plugins: [plugin, { ...plugin, id: 'b', name: 'B', games: [] }],
            },
        });
        const waiting = api({ data: null });
        const at = (a: PluginsApi, seq: number) => (
            <PluginsPage mayChange api={a} gameId="doom" focusPluginId="b" focusSeq={seq} />
        );
        const r = render(at(waiting, 1));
        r.rerender(at(loaded, 1));
        expect(window.location.hash).toBe('#settings/plugins/b');
        expect(r.container.querySelector('.plugin-page-title')?.textContent).toBe('B');
        await act(async () => {
            window.location.hash = '#settings/plugins';
            await new Promise(done => setTimeout(done, 0));
        });
        expect(r.text()).toContain('2 installed');
        r.rerender(at(loaded, 2));
        expect(window.location.hash).toBe('#settings/plugins/b');
    });

    describe('FIRSTRUN-32, FIRSTRUN-33: what a Windows PC cannot do is not offered', () => {
        afterEach(() => vi.unstubAllGlobals());
        const noFolder: PluginView['games'][number] = {
            ...doomGame,
            sources: [],
            lookedFor: [{ folder: '~/Steam/rerelease', files: 'every .wad file' }],
        };
        const shown = async (pcOs: 'windows' | 'other', readsOnWindows: boolean | undefined) => {
            vi.stubGlobal(
                'fetch',
                vi.fn(() =>
                    Promise.resolve(new Response(JSON.stringify({ pcOs, windowsGames: false }))),
                ),
            );
            const a = api({
                data: {
                    ...(api().data as PluginsResponse),
                    plugins: [
                        {
                            ...plugin,
                            ...(readsOnWindows === undefined ? {} : { readsOnWindows }),
                            games: [noFolder],
                        },
                    ],
                },
            });
            const r = render(<OnPluginPage mayChange api={a} />);
            await act(async () => {
                await new Promise(done => setTimeout(done, 0));
            });
            return r.text();
        };

        it('FIRSTRUN-32: says "Not read on Windows yet." in place of the live switch, for a plugin the PC says reads nothing there', async () => {
            const text = await shown('windows', false);
            expect(text).toContain('Not read on Windows yet.');
            expect(text).not.toContain('Read the live game');
        });

        it('FIRSTRUN-32: keeps the switch for a plugin that is read there, on another system, and when the PC says nothing', async () => {
            for (const [os, reads] of [
                ['windows', true],
                ['other', false],
                ['windows', undefined],
            ] as const) {
                const text = await shown(os, reads);
                expect(text).toContain('Read the live game');
                expect(text).not.toContain('Not read on Windows yet.');
            }
        });

        it('FIRSTRUN-33: leaves out the extract-assets command on Windows, and keeps it elsewhere', async () => {
            expect(await shown('windows', true)).not.toContain('gameslate extract-assets');
            expect(await shown('other', true)).toContain('gameslate extract-assets doom');
        });
    });
});
