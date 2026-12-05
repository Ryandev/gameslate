import type { JobStatus, PluginView } from '@gameslate/sdk';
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
        data: { plugins: [plugin], job: null },
        error: null,
        setFeature: vi.fn(async () => {}),
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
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
        const a = api({ data: { plugins: [plugin], job: job({}) } });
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
        const r = render(<PluginsSection api={api({ data: { plugins: [plugin], job: done } })} />);
        expect(r.text()).toContain('Done: 32 built, 1 failed');
        expect(r.text()).toContain('XNOD');
        expect(r.button('Rebuild')).toBeDefined();
    });

    it('hides the folders while map building is switched off', () => {
        const off = {
            ...plugin,
            features: { ...plugin.features, assets: { available: true, on: false } },
        };
        const r = render(<PluginsSection api={api({ data: { plugins: [off], job: null } })} />);
        expect(r.button('Build maps')).toBeUndefined();
    });

    /* Regression: the block followed "a job is running", so it snapped shut, hiding the result,
     * the moment the job finished. */
    it('stays open with the result when the job finishes', () => {
        const container = document.createElement('div');
        const root = createRoot(container);
        const show = (j: JobStatus) =>
            act(() =>
                root.render(<PluginsSection api={api({ data: { plugins: [plugin], job: j } })} />),
            );
        show(job({}));
        expect(container.querySelector('details')?.open).toBe(true);
        show(job({ state: 'done', done: 33, built: 33 }));
        expect(container.querySelector('details')?.open).toBe(true);
        expect(container.textContent).toContain('Done: 33 built, 0 failed');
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
