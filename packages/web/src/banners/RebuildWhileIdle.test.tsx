import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@gameslate/sdk';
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

describe('the building box is gone (NOTICE-11)', () => {
    it('NOTICE-11: a build of this game shows nothing over the pages, no count and no bar', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(pluginsData({ job }))))),
        );
        const m = {
            gameId: 'g',
            pack: { buildsAssets: true },
        } as unknown as Parameters<typeof RebuildWhileIdle>[0]['m'];
        const r = render(<RebuildWhileIdle m={m} mayChange />);
        await settle();
        expect(r.container.innerHTML).toBe('');
        expect(r.container.querySelector('[role=progressbar], .maps-build-toast')).toBeNull();
    });
});
