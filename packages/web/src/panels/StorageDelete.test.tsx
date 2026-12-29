import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StorageResponse } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { NO_PLUGIN, StorageBody, StoragePage } from './StoragePage.js';

/* Delete in Settings → Storage, for maps a removed plugin left (SETTINGS-698, 697). */

const MB = 1024 * 1024;
const plugins = [{ games: [{ id: 'mm', title: 'Majora’s Mask' }] }] as never;
const data = (): StorageResponse => ({
    totalBytes: 300 * MB,
    maps: [
        { gameId: 'gone', bytes: 2 * MB },
        { gameId: 'mm', bytes: 40 * MB },
    ],
});
const rowsWithDelete = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.storage-row button')].map(
        b => b.closest('.storage-row')?.textContent,
    );
const settle = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });

afterEach(() => vi.unstubAllGlobals());

describe('Delete in Storage', () => {
    it('SETTINGS-698: only a row no plugin lists has Delete, red', () => {
        const r = render(
            <StorageBody data={data()} error={null} plugins={plugins} onDelete={vi.fn()} />,
        );
        expect(rowsWithDelete(r)).toEqual([`${NO_PLUGIN}2.0 MBDelete`]);
        expect(r.button('Delete')?.className).toContain('settings-btn-danger');
    });

    it('SETTINGS-698: none while the plugin list has not arrived, and none for a device that may not change', () => {
        const wait = render(
            <StorageBody data={data()} error={null} plugins={null} onDelete={vi.fn()} />,
        );
        expect(rowsWithDelete(wait)).toEqual([]);
        const view = render(<StorageBody data={data()} error={null} plugins={plugins} />);
        expect(rowsWithDelete(view)).toEqual([]);
    });

    it('SETTINGS-698: a page that may not change settings is given no Delete', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(data())))),
        );
        const r = render(<StoragePage plugins={plugins} />);
        await settle();
        expect(r.button('Delete')).toBeUndefined();
    });

    it('SETTINGS-698, 697: Delete asks with the plugin-gone words, and after it Storage reads the PC again', async () => {
        let after = false;
        const asked: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                asked.push(url);
                if (url === '/api/maps/delete') {
                    after = true;
                    return Promise.resolve(new Response(JSON.stringify({ freedBytes: 2 * MB })));
                }
                const body = after
                    ? { totalBytes: 298 * MB, maps: [{ gameId: 'mm', bytes: 40 * MB }] }
                    : data();
                return Promise.resolve(new Response(JSON.stringify(body)));
            }),
        );
        const r = render(<StoragePage plugins={plugins} mayChange />);
        await settle();
        r.click(r.button('Delete'));
        await settle();
        const popup = r.container.querySelector('[role="dialog"]')?.textContent ?? '';
        expect(popup).toContain('Delete these maps?');
        expect(popup).toContain('freeing 2.0 MB');
        expect(popup).toContain('Its plugin isn’t installed or is hidden.');
        expect(popup).not.toContain('gone');
        r.click(r.container.querySelectorAll<HTMLElement>('[role="dialog"] button')[1]);
        await settle();
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        expect(r.text()).toContain('GameSlate uses 298 MB');
        expect(r.container.querySelectorAll('.storage-row')).toHaveLength(1);
        expect(asked.filter(u => u === '/api/storage')).toHaveLength(3);
    });
});
