import type { InstalledInfo, JobStatus, PluginsResponse, PluginView } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginsApi, PreviewToAdd } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { prompt } from '../testing/consent.js';
import { consentState } from '../testing/consent.js';
import { PluginsPage, type PluginsPageProps } from './PluginsPage.js';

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
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
        blockGame: vi.fn(async () => {}),
        isSaving: () => false,
        blockFolder: vi.fn(async () => {}),
        preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
        install: vi.fn(() => Promise.resolve()),
        update: vi.fn(async () => {}),
        installKnown: vi.fn(async () => {}),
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

    it('SETTINGS-09, NOTICE-08, SETTINGS-590: shows a running job with progress under the name and state, with no button to stop it or start another', () => {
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
        /* a build is started and stopped on the game's page (SETTINGS-376), never here */
        expect(r.button('Build maps')).toBeUndefined();
        expect(r.button('Cancel')).toBeUndefined();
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

    it('marks a plugin with an update notice, and says what to do on its page', () => {
        const warning =
            'Reads Mario Kart 64 by its header only: update the plugin to pin the exact image. Mabel stops loading it at plugin contract 6.';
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
                            wants: [
                                { key: 'memory:x', label: "Read X's memory while it runs" },
                                { key: 'files:["~/G","*"]', label: 'Read every file in ~/G' },
                            ],
                            blocked: null,
                        },
                    }),
                },
            ]),
        });
        const r = render(<OnPluginPage mayChange api={a} gameId={plugin.games[0]?.id} />);
        expect(r.text()).toContain('Version 0.159.0 is available, wants:');
        expect(r.text()).toContain("Read X's memory while it runs");
        await clickAsync(r.button('Allow and update'));
        expect(a.installKnown).toHaveBeenCalledWith(plugin.id, 'd'.repeat(64), [
            'files:["~/G","*"]',
        ]);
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
        await clickAsync(r.button('Add'));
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
const installedInfo = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.com/latest/download/manifest.json',
    updates: true,
    autoUpdate: true,
    update: null,
    checkError: null,
    index: null,
    ...over,
});

const preview: PreviewToAdd = {
    cameFrom: null,
    shown: 'c'.repeat(64),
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
        expect(r.button('Add')?.disabled).toBe(true);
        type(r.container.querySelector('input[type="url"]'), ` ${preview.url} `);
        await clickAsync(r.button('Add'));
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
        expect(a.install).toHaveBeenCalledWith(preview.url, preview.shown);
        expect(r.text()).not.toContain('Games: Mario Kart 64');
    });

    it('FILES-10: the install preview lists the files with what the plugin may do', async () => {
        const a = api({ preview: vi.fn(() => Promise.resolve(preview)) });
        const r = render(<OnPluginPage at={null} api={a} mayChange />);
        type(r.container.querySelector('input[type="url"]'), preview.url);
        await clickAsync(r.button('Add'));
        expect(r.text()).toContain('~/Games/N64: every .z64 file');
    });

    it('says a plain zip without a checksum gets no updates, and cancels', async () => {
        const zip = { ...preview, kind: 'zip' as const, checksum: 'none' as const };
        const a = api({ data: data([]), preview: vi.fn(() => Promise.resolve(zip)) });
        const r = render(<OnPluginPage mayChange api={a} />);
        type(r.container.querySelector('input[type="url"]'), 'https://example.com/p.zip');
        await clickAsync(r.button('Add'));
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
        await clickAsync(r.button('Add'));
        const said = [...r.container.querySelectorAll('.plugin-job-note')]
            .map(p => p.textContent ?? '')
            .filter(t => t.startsWith('Replaces'));
        expect(said).toEqual(line ? [line] : []);
    });

    it('asks before an update that wants more, naming what it wants', () => {
        const wants = [{ key: 'memory:b', label: "Read Game B's memory while it runs" }];
        const update = {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            shown: 'c'.repeat(64),
            wants,
            automatic: false,
        };
        const info = installedInfo({ update: { ...update, waitingForGame: false } });
        const a = api({ data: data([{ ...plugin, installed: info }]) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text()).toContain('Version 1.1.0 is available, wants:');
        expect(r.text()).toContain("Read Game B's memory while it runs");
        expect(r.text()).not.toContain('Installs itself');
        r.click(r.button('Allow and update'));
        expect(a.update).toHaveBeenCalledWith('idtech1', 'c'.repeat(64), []);
    });

    /* Review fix: a version the daemon won't install by itself was shown as installing itself */
    it('says an update installs itself only when the daemon says so', () => {
        const update = {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            wants: [],
            shown: 'c'.repeat(64),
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
        expect(show(true)).toContain('1.1.0 installs by itself within a day.');
        expect(show(true)).not.toContain('shortly');
        expect(show(false)).not.toContain('Installs itself');
    });

    /* the lead, 2027-01-01: a waiting plugin was offered twice, "Update available" and "Update to", with its question twice */
    it('SETTINGS-908: an update found at the link and the core’s pin of the same version are one offer, one button, one question', async () => {
        const wants = [{ key: 'memory:b', label: "Read Game B's memory while it runs" }];
        const update = {
            version: '0.3.6',
            sha256: 'b'.repeat(64),
            wants,
            automatic: false,
            shown: 'c'.repeat(64),
            waitingForGame: false,
        };
        const index = { version: '0.3.6', sha256: 'b'.repeat(64), wants, blocked: null };
        const a = api({ data: data([{ ...plugin, installed: installedInfo({ update, index }) }]) });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.text().match(/Version 0\.3\.6 is available/g)).toHaveLength(1);
        expect(r.text()).not.toContain('Update to');
        expect(r.text().match(/Read Game B's memory/g)).toHaveLength(1);
        expect(
            [...r.container.querySelectorAll('button')].filter(b => /update/i.test(b.textContent)),
        ).toHaveLength(2);
        await clickAsync(r.button('Allow and update'));
        expect(a.update).toHaveBeenCalledWith('idtech1', 'c'.repeat(64), []);
        expect(a.installKnown).not.toHaveBeenCalled();
    });

    it('SETTINGS-908: with two different versions the newer is the one offer', () => {
        const update = {
            version: '0.3.5',
            sha256: 'a'.repeat(64),
            wants: [],
            automatic: false,
            shown: 'c'.repeat(64),
            waitingForGame: false,
        };
        const index = { version: '0.3.6', sha256: 'b'.repeat(64), wants: [], blocked: null };
        const r = render(
            <OnPluginPage
                mayChange
                api={api({
                    data: data([{ ...plugin, installed: installedInfo({ update, index }) }]),
                })}
            />,
        );
        expect(r.text()).toContain('Version 0.3.6 is available.');
        expect(r.text()).not.toContain('0.3.5');
    });

    it('offers no button for an update waiting for the game to close', () => {
        const update = {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            wants: [],
            automatic: true,
            shown: 'c'.repeat(64),
            waitingForGame: true,
        };
        const r = render(
            <OnPluginPage
                mayChange
                api={api({ data: data([{ ...plugin, installed: installedInfo({ update }) }]) })}
            />,
        );
        expect(r.text()).toContain('1.1.0 installs by itself once you stop playing.');
        expect(r.button('Update')).toBeUndefined();
    });

    it('removes and switches auto-update for an installed plugin', async () => {
        const a = api({ data: data([{ ...plugin, installed: installedInfo() }]) });
        const r = render(<OnPluginPage mayChange api={a} />);
        /* where it came from is a fact of the page (SETTINGS-314), not a line of the controls */
        expect(r.text()).toContain('https://example.com/latest/download/manifest.json');
        expect(r.button(/Hide/)).toBeUndefined();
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

    it('has no Update automatically for a plugin from the index: it updates by itself and the switch changes nothing', () => {
        const a = api({
            data: data([{ ...plugin, installed: installedInfo({ fromIndex: true }) }]),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        expect(r.button('Remove plugin')).toBeDefined();
        expect(r.button(/Update automatically/)).toBeUndefined();
    });

    /* the update waiting for a tap, with nothing new asked: its button is "Update" */
    const waiting = installedInfo({
        update: {
            version: '1.1.0',
            sha256: 'b'.repeat(64),
            wants: [],
            automatic: false,
            shown: 'c'.repeat(64),
            waitingForGame: false,
        },
    });

    /* a double tap on one action sent it twice (SETTINGS-328) */
    it('SETTINGS-328: takes one action at a time, Remove plugin included', () => {
        const a = api({
            data: data([{ ...plugin, installed: waiting }]),
            update: vi.fn(() => new Promise<void>(() => {})),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        r.click(r.button('Update'));
        expect(r.button('Update')?.disabled).toBe(true);
        expect(r.button('Remove plugin')?.disabled).toBe(true);
        expect(r.button(/Update automatically/)?.disabled).toBe(true);
        expect(a.update).toHaveBeenCalledTimes(1);
    });

    /* PLUGINS-09: a version that couldn't be installed is said at the plugin, and nothing offers
     * a way back to an older one */
    it('PLUGINS-09: says why a version was dropped and which one is still in use, with no way back', () => {
        const said = "1.1.0 couldn't be installed: it didn't load, 1.0.0 is still in use";
        const r = render(
            <OnPluginPage
                mayChange
                api={api({
                    data: data([{ ...plugin, installed: installedInfo({ checkError: said }) }]),
                })}
            />,
        );
        expect(r.text()).toContain(said);
        expect(r.text()).not.toMatch(/Go back|Roll back/);
    });

    it('SETTINGS-328: while Remove is being sent nothing else on the page can be changed or removed again', async () => {
        const a = api({
            data: data([{ ...plugin, installed: waiting }]),
            remove: vi.fn(() => new Promise<void>(() => {})),
        });
        const r = render(<OnPluginPage mayChange api={a} />);
        await clickAsync(r.button('Remove plugin'));
        await clickAsync(
            r.container.querySelector<HTMLButtonElement>('.settings-popup .settings-btn-danger') ??
                undefined,
        );
        expect(a.remove).toHaveBeenCalledTimes(1);
        expect(r.button('Update')?.disabled).toBe(true);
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
        await clickAsync(r.button('Add'));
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
        expect(r.text()).toContain('Reads .z64 files from:~/ROMs/n64');
        r.click(r.button('Cancel'));
        expect(a.acceptFiles).not.toHaveBeenCalled();
        expect(a.setHidden).not.toHaveBeenCalled();
        r.click(r.button('Show'));
        await clickAsync(r.button('Allow'));
        expect(a.acceptFiles).toHaveBeenCalledWith('n64', grants);
        expect(a.setHidden).toHaveBeenCalledWith('n64', false);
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
        expect(r.button('Add')).toBeUndefined();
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

describe('what Mabel reads (#25)', () => {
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

    /* SETTINGS-71 and SETTINGS-106 (Reading now, Never read) moved to a game's Exact details:
     * PermissionDetails.test.tsx (SETTINGS-592) */

    it("SETTINGS-72: lists what the plugin may read in the core's lines, as text", () => {
        const p: PluginView = { ...plugin, mayRead: ['Read <b>the memory</b> of doom.exe'] };
        const r = render(<OnPluginPage mayChange api={api({ data: data({}, p) })} />);
        expect(r.text()).toContain('May readRead <b>the memory</b> of doom.exe');
        expect(r.container.querySelector('b')).toBeNull();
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
                            problem: "Can't read what you blocked Mabel from reading: damaged",
                            games: [],
                            folders: [],
                        },
                    }),
                })}
            />,
        ).text();
        expect(text).toContain("Can't read what you blocked Mabel from reading: damaged");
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

    it('SETTINGS-649: the Allow of a block not offered now says Saving… while the PC saves it, by its own key', () => {
        const blocks = { problem: null, games: ['gone'], folders: ['~/Games/gone'] };
        const withSaving = (key: string) => {
            const r = render(
                <OnPluginPage
                    at={null}
                    mayChange
                    api={api({ data: data({ blocks }), isSaving: k => k === key })}
                />,
            );
            const labels = [...r.container.querySelectorAll('button')].map(b =>
                b.getAttribute('aria-label'),
            );
            return { r, labels };
        };
        const game = withSaving('game:gone');
        expect(game.labels).not.toContain('Allow gone');
        expect(game.labels).toContain('Allow ~/Games/gone');
        expect(game.r.text()).toContain('Saving…');
        const folder = withSaving('folder:~/Games/gone');
        expect(folder.labels).toContain('Allow gone');
        expect(folder.labels).not.toContain('Allow ~/Games/gone');
        expect(folder.r.text()).toContain('Saving…');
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
        /* before the first plugin's row in the page's order */
        const card = r.container.querySelector('a.settings-row');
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
});
