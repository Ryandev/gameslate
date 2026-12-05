import type {
    InstalledInfo,
    JobStatus,
    PluginPreview,
    PluginsResponse,
    PluginView,
} from '@gameslate/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { jobSummary, PluginsSection } from './PluginsSection.js';

const plugin: PluginView = {
    id: 'idtech1',
    name: 'idTech 1',
    version: '0.1.0',
    untested: false,
    installed: null,
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    games: [
        {
            id: 'doom',
            title: 'Doom',
            sources: [{ label: 'Steam DOOM + DOOM II', folder: '~/Steam/rerelease' }],
        },
    ],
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

function api(over: Partial<PluginsApi> = {}): PluginsApi {
    return {
        data: { plugins: [plugin], job: null, hidden: [], refused: [], installError: null },
        error: null,
        setFeature: vi.fn(async () => {}),
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
        preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
        install: vi.fn(() => Promise.resolve()),
        update: vi.fn(async () => {}),
        rollback: vi.fn(async () => {}),
        remove: vi.fn(async () => {}),
        setHidden: vi.fn(async () => {}),
        setAutoUpdate: vi.fn(async () => {}),
        ...over,
    };
}

describe('PluginsSection', () => {
    it("starts a build from a folder found on the PC, and flips a plugin's switches", () => {
        const a = api();
        const r = render(<PluginsSection api={a} />);
        r.click(r.button('Build maps'));
        expect(a.startJob).toHaveBeenCalledWith('doom', '~/Steam/rerelease');
        r.click(r.button(/Read the live game/));
        expect(a.setFeature).toHaveBeenCalledWith('idtech1', 'live', false);
    });

    it('shows a running job with progress and cancel, and no second build', () => {
        const a = api({
            data: { plugins: [plugin], job: job({}), hidden: [], refused: [], installError: null },
        });
        const r = render(<PluginsSection api={a} />);
        expect(r.text()).toContain('Building 5 of 33: Doom II: MAP05');
        expect(r.button('Build maps')).toBeUndefined();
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
            <PluginsSection
                api={api({
                    data: {
                        plugins: [plugin],
                        job: done,
                        hidden: [],
                        refused: [],
                        installError: null,
                    },
                })}
            />,
        );
        expect(r.text()).toContain('Done: 32 built, 1 failed');
        expect(r.text()).toContain('XNOD');
        expect(r.button('Rebuild')).toBeDefined();
    });

    it('hides the folders while map building is switched off', () => {
        const off = {
            ...plugin,
            features: { ...plugin.features, assets: { available: true, on: false } },
        };
        const r = render(
            <PluginsSection
                api={api({
                    data: {
                        plugins: [off],
                        job: null,
                        hidden: [],
                        refused: [],
                        installError: null,
                    },
                })}
            />,
        );
        expect(r.button('Build maps')).toBeUndefined();
    });

    /* Regression: the block followed "a job is running", so it snapped shut, hiding the result,
     * the moment the job finished. */
    it('stays open with the result when the job finishes', () => {
        const container = document.createElement('div');
        const root = createRoot(container);
        const show = (j: JobStatus) =>
            act(() =>
                root.render(
                    <PluginsSection
                        api={api({
                            data: {
                                plugins: [plugin],
                                job: j,
                                hidden: [],
                                refused: [],
                                installError: null,
                            },
                        })}
                    />,
                ),
            );
        show(job({}));
        expect(container.querySelector('details')?.open).toBe(true);
        show(job({ state: 'done', done: 33, built: 33 }));
        expect(container.querySelector('details')?.open).toBe(true);
        expect(container.textContent).toContain('Done: 33 built, 0 failed');
    });
});

const data = (plugins: PluginView[], over: Partial<PluginsResponse> = {}): PluginsResponse => ({
    plugins,
    job: null,
    hidden: [],
    refused: [],
    installError: null,
    ...over,
});

const installedInfo = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.com/latest/download/manifest.json',
    updates: true,
    autoUpdate: true,
    previous: null,
    update: null,
    checkError: null,
    ...over,
});

const preview: PluginPreview = {
    url: 'https://example.com/latest/download/manifest.json',
    kind: 'manifest',
    id: 'n64',
    name: 'Nintendo 64',
    version: '1.0.0',
    games: [{ id: 'mk64', title: 'Mario Kart 64' }],
    permissions: [
        { key: 'memory:mk64', label: "Read Mario Kart 64's memory while it runs" },
        { key: 'files:~/Games/N64', label: 'Read your game files in ~/Games/N64 to build maps' },
    ],
    sha256: 'a'.repeat(64),
    checksum: 'manifest',
    replaces: null,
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

describe('PluginsSection: plugins added by URL', () => {
    it('looks a URL up, shows what the plugin may do, and installs only on confirmation', async () => {
        const a = api({ data: data([]), preview: vi.fn(() => Promise.resolve(preview)) });
        const r = render(<PluginsSection api={a} />);
        expect(r.button('Look up')?.disabled).toBe(true);
        type(r.container.querySelector('input[type="url"]'), ` ${preview.url} `);
        await clickAsync(r.button('Look up'));
        expect(a.preview).toHaveBeenCalledWith(preview.url);
        expect(a.install).not.toHaveBeenCalled();
        expect(r.text()).toContain('Nintendo 64');
        expect(r.text()).toContain('Games: Mario Kart 64');
        expect(r.text()).toContain("Read Mario Kart 64's memory while it runs");
        const listed = [...r.container.querySelectorAll('.plugin-permissions li')];
        expect(listed.map(li => li.textContent)).toEqual(preview.permissions.map(p => p.label));
        expect(r.text()).toContain('Updates come from this address.');
        await clickAsync(r.button('Install'));
        expect(a.install).toHaveBeenCalledWith(preview.url, preview.sha256);
        expect(r.text()).not.toContain('Games: Mario Kart 64');
    });

    it('says a plain zip without a checksum gets no updates, and cancels', async () => {
        const zip = { ...preview, kind: 'zip' as const, checksum: 'none' as const };
        const a = api({ data: data([]), preview: vi.fn(() => Promise.resolve(zip)) });
        const r = render(<PluginsSection api={a} />);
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
        const r = render(<PluginsSection api={a} />);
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
        const r = render(<PluginsSection api={a} />);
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
                <PluginsSection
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
            <PluginsSection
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
        const r = render(<PluginsSection api={a} />);
        expect(r.text()).toContain('From https://example.com/latest/download/manifest.json');
        expect(r.button(/Hide/)).toBeUndefined();
        await clickAsync(r.button('Go back to 0.9.0'));
        expect(a.rollback).toHaveBeenCalledWith('idtech1');
        await clickAsync(r.button('Remove'));
        expect(a.remove).toHaveBeenCalledWith('idtech1');
        await clickAsync(r.button(/Update automatically/));
        expect(a.setAutoUpdate).toHaveBeenCalledWith('idtech1', false);
    });

    /* Review fix: a double tap on "Go back" rolled back twice, ending on the version left */
    it('takes one action at a time', () => {
        const a = api({
            data: data([{ ...plugin, installed: installedInfo({ previous: '0.9.0' }) }]),
            rollback: vi.fn(() => new Promise<void>(() => {})),
        });
        const r = render(<PluginsSection api={a} />);
        r.click(r.button('Go back to 0.9.0'));
        expect(r.button('Go back to 0.9.0')?.disabled).toBe(true);
        expect(r.button('Remove')?.disabled).toBe(true);
        expect(a.rollback).toHaveBeenCalledTimes(1);
    });

    it('shows why a look-up failed, beside the field', async () => {
        const a = api({
            data: data([]),
            preview: vi.fn(() => Promise.reject(new Error('only https URLs are fetched'))),
        });
        const r = render(<PluginsSection api={a} />);
        type(r.container.querySelector('input[type="url"]'), 'http://example.com/m.json');
        await clickAsync(r.button('Look up'));
        expect(r.text()).toContain('only https URLs are fetched');
        expect(r.button('Install')).toBeUndefined();
    });

    it('hides a preset (no remove) and shows a hidden one again', () => {
        const hidden = [{ id: 'n64', name: 'Nintendo 64', version: '0.43.0' }];
        const a = api({ data: data([plugin], { hidden }) });
        const r = render(<PluginsSection api={a} />);
        expect(r.button('Remove')).toBeUndefined();
        r.click(r.button('Hide (built in)'));
        expect(a.setHidden).toHaveBeenCalledWith('idtech1', true);
        expect(r.text()).toContain('Hidden: Nintendo 64 0.43.0');
        r.click(r.button('Show'));
        expect(a.setHidden).toHaveBeenCalledWith('n64', false);
    });

    /* Review fix: a plugin the daemon refused showed only in the journal */
    it('lists the plugins the daemon refused, with the reason', () => {
        const refused = [
            { name: 'pd', version: '0.2.0', reason: 'n64 already provides perfect-dark' },
            { name: 'broken', version: null, reason: 'invalid manifest: id Required' },
        ];
        const r = render(<PluginsSection api={api({ data: data([plugin], { refused }) })} />);
        expect(r.text()).toContain('Not loaded: pd 0.2.0: n64 already provides perfect-dark');
        expect(r.text()).toContain('Not loaded: broken: invalid manifest: id Required');
    });

    it("says why plugins can't be added while the install record is damaged", () => {
        const a = api({ data: data([], { installError: 'installed.json is damaged' }) });
        const r = render(<PluginsSection api={a} />);
        expect(r.text()).toContain('installed.json is damaged');
        expect(r.button('Look up')).toBeUndefined();
        /* whether a plugin is built in or added is unknown: neither set of controls */
        const both = render(
            <PluginsSection api={api({ data: data([plugin], { installError: 'damaged' }) })} />,
        );
        expect(both.button(/Hide/)).toBeUndefined();
        expect(both.button('Remove')).toBeUndefined();
    });
});

describe('jobSummary', () => {
    it.each([
        [
            'nothing changed since the last build',
            { built: 0, upToDate: 33, failed: 0 },
            'Up to date',
        ],
        [
            'some rebuilt, some skipped',
            { built: 2, upToDate: 31, failed: 0 },
            'Done: 2 built, 31 up to date, 0 failed',
        ],
        ['a first build', { built: 32, upToDate: 0, failed: 1 }, 'Done: 32 built, 1 failed'],
    ])('%s', (_name, counts, expected) => {
        expect(jobSummary(job({ state: 'done', done: 33, ...counts }))).toBe(expected);
    });

    it('names what the builder threads are working on while it runs', () => {
        const running = { state: 'running', done: 3, total: 10, current: 'Done earlier' } as const;
        expect(jobSummary(job({ ...running, building: ['Forest Temple', 'Fire Temple'] }))).toBe(
            'Building 3 of 10: Forest Temple, Fire Temple',
        );
        expect(jobSummary(job({ ...running, building: [] }))).toBe(
            'Building 3 of 10: Done earlier',
        );
    });

    it('never calls a cancelled job up to date', () => {
        expect(jobSummary(job({ state: 'cancelled', built: 0, upToDate: 3, failed: 0 }))).toBe(
            'Cancelled: 0 built, 3 up to date, 0 failed',
        );
    });
});
