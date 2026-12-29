import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StorageResponse } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { storageRows } from '../settings/storage-view.js';
import { NO_PLUGIN, StorageBody, StoragePage } from './StoragePage.js';
import { STORAGE_UNREAD } from '../hooks/useStorage.js';

/* Settings → Storage (SETTINGS-410 to 414). */

const MB = 1024 * 1024;
const plugins = [{ games: [{ id: 'mm', title: 'Majora’s Mask' }] }, { games: [] }] as never;

const data = (over: Partial<StorageResponse> = {}): StorageResponse => ({
    totalBytes: 300 * MB,
    maps: [
        { gameId: 'gone', bytes: 2 * MB },
        { gameId: 'mm', bytes: 40 * MB },
    ],
    ...over,
});

const names = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.storage-row')].map(li => li.textContent);

afterEach(() => vi.unstubAllGlobals());

describe('StorageBody', () => {
    it('SETTINGS-411: says what GameSlate uses and that the player’s own games aren’t counted', () => {
        const r = render(<StorageBody data={data()} error={null} plugins={plugins} />);
        expect(r.text()).toContain(
            'GameSlate uses 300 MB on your PC. Your own games aren’t counted.',
        );
    });

    it('SETTINGS-698: a read after a delete that failed is said beside the old sizes, which stay', () => {
        const r = render(<StorageBody data={data()} error={STORAGE_UNREAD} plugins={plugins} />);
        expect(r.text()).toContain(STORAGE_UNREAD);
        expect(r.text()).toContain('The sizes below are from before.');
        expect(r.text()).toContain('300 MB');
    });

    it('SETTINGS-412: every game’s built maps, largest first, by title; no plugin says so, never an id', () => {
        const r = render(<StorageBody data={data()} error={null} plugins={plugins} />);
        expect(names(r)).toEqual(['Majora’s Mask40 MB', `${NO_PLUGIN}2.0 MB`]);
        expect(r.text()).not.toContain('gone');
    });

    it('SETTINGS-412: with no maps built the page says so', () => {
        const r = render(<StorageBody data={data({ maps: [] })} error={null} plugins={plugins} />);
        expect(names(r)).toEqual([]);
        expect(r.text()).toContain('No maps are built.');
    });

    it('SETTINGS-414: a PC that couldn’t answer is said, with no size', () => {
        const r = render(<StorageBody data={null} error={STORAGE_UNREAD} plugins={plugins} />);
        expect(r.text()).toBe("The PC's storage couldn't be read.");
    });
});

describe('storageRows', () => {
    it('SETTINGS-412: sorts largest first whatever order the PC sent, ties by id', () => {
        const rows = storageRows(
            [
                { gameId: 'b', bytes: 5 },
                { gameId: 'a', bytes: 5 },
                { gameId: 'c', bytes: 9 },
            ],
            [],
        );
        expect(rows.map(r => r.gameId)).toEqual(['c', 'a', 'b']);
    });
});

describe('StoragePage', () => {
    it('SETTINGS-414: asks the PC once, reads the answer through its schema, and says a bad one', async () => {
        const fetcher = vi.fn((_url: string) =>
            Promise.resolve(new Response(JSON.stringify(data()))),
        );
        vi.stubGlobal('fetch', fetcher);
        const r = render(<StoragePage plugins={plugins} />);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher.mock.calls[0]?.[0]).toBe('/api/storage');
        expect(r.text()).toContain('300 MB');
        r.unmount();
        /* a path in an answer is no answer: the schema takes sizes and ids only */
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify({ totalBytes: 1, maps: [], path: '/home/user' })),
                ),
            ),
        );
        const bad = render(<StoragePage plugins={plugins} />);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(bad.text()).toBe(STORAGE_UNREAD);
    });
});
