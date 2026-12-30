import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@mabelguide/sdk';
import { pluginsData } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { RebuildWhileIdle } from './RebuildWhileIdle.js';

const job: JobStatus = {
    id: 1,
    gameId: 'g',
    folder: 'f',
    state: 'running',
    total: 38,
    done: 7,
    built: 7,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
};
const settle = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
afterEach(() => vi.unstubAllGlobals());
/* the strip needs the plugin that is newer than the maps, or it draws nothing at all */
const model = {
    gameId: 'g',
    pack: { buildsAssets: true },
    mapsOlderBy: 'p',
    mapsOlderVersion: '2.0.0',
    shell: { tab: 'map' },
} as unknown as Parameters<typeof RebuildWhileIdle>[0]['m'];

describe('the building box is gone (NOTICE-11)', () => {
    it('NOTICE-11: a build of this game shows nothing over the pages, no count and no bar', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(pluginsData({ job }))))),
        );
        const r = render(<RebuildWhileIdle m={model} mayChange />);
        await settle();
        expect(r.container.innerHTML).toBe('');
        expect(r.container.querySelector('[role=progressbar], .maps-build-toast')).toBeNull();
    });

    it('NOTICE-11: with no build, or after one that failed, the strip is there', async () => {
        for (const data of [
            pluginsData({}),
            pluginsData({ job: { ...job, state: 'failed', built: 0 } }),
        ]) {
            vi.stubGlobal(
                'fetch',
                vi.fn(() => Promise.resolve(new Response(JSON.stringify(data)))),
            );
            const r = render(<RebuildWhileIdle m={model} mayChange />);
            await settle();
            expect(r.container.innerHTML).not.toBe('');
            r.unmount();
        }
    });
});
