import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { FirstBootBanner, FIRST_BOOT_CLAIMED, FIRST_BOOT_OTHER } from './FirstBootBanner.js';

/* The PC's page after a Factory reset (PAIRING-65): the daemon says once that a reset started on
 * the PC happened, and the page says who became the primary device. */

const pc = (main: 'none' | 'pc' | 'device') => ({ asker: 'pc', devices: [], pending: [], main });

/** A PC whose first-boot answer is `first` (or a refusal when null) and whose primary device is
 * whatever `mains` says, one answer per read, the last one repeating. */
function stubPc(first: { reset: boolean } | null, mains: ('none' | 'pc' | 'device')[]) {
    const calls: string[] = [];
    const posts: string[] = [];
    let read = 0;
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(url);
            if (url === '/api/first-boot') posts.push(init?.method ?? 'GET');
            if (url === '/api/first-boot')
                return Promise.resolve(
                    first === null
                        ? Response.json(
                              { error: 'Only GameSlate on the PC itself can do this' },
                              { status: 403 },
                          )
                        : Response.json(first),
                );
            const main = mains[Math.min(read++, mains.length - 1)] ?? 'none';
            return Promise.resolve(Response.json(pc(main)));
        }),
    );
    return Object.assign(calls, { posts });
}

const settle = () => act(async () => {});
const notice = (r: ReturnType<typeof render>) => r.container.querySelector('[role="status"]');

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('FirstBootBanner', () => {
    it('PAIRING-65: after a reset, a PC page that claimed says so in the spec’s words', async () => {
        const calls = stubPc({ reset: true }, ['pc']);
        const r = render(<FirstBootBanner />);
        await settle();
        expect(notice(r)?.textContent).toBe(
            'GameSlate was reset. This device is now the primary device.',
        );
        expect(FIRST_BOOT_CLAIMED).toBe(
            'GameSlate was reset. This device is now the primary device.',
        );
        expect(calls[0]).toBe('/api/first-boot');
        expect(calls.posts).toEqual(['POST']);
    });

    it('PAIRING-65: a PC page that lost the claim to another device says so', async () => {
        stubPc({ reset: true }, ['device']);
        const r = render(<FirstBootBanner />);
        await settle();
        expect(notice(r)?.textContent).toBe(
            'GameSlate was reset. Another device is now the primary device.',
        );
        expect(FIRST_BOOT_OTHER).toBe(
            'GameSlate was reset. Another device is now the primary device.',
        );
    });

    it('PAIRING-65: until the page has claimed, it says nothing wrong, and says who won when it knows', async () => {
        vi.useFakeTimers();
        stubPc({ reset: true }, ['none', 'none', 'pc']);
        const r = render(<FirstBootBanner />);
        await settle();
        expect(notice(r)).toBeNull();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(notice(r)?.textContent).toBe(FIRST_BOOT_CLAIMED);
    });

    it('PAIRING-65: no reset to tell of shows nothing and asks nothing more', async () => {
        const calls = stubPc({ reset: false }, ['pc']);
        const r = render(<FirstBootBanner />);
        await settle();
        expect(notice(r)).toBeNull();
        expect([...calls]).toEqual(['/api/first-boot']);
    });

    it('PAIRING-65: a page that is not the PC’s (the answer is refused) shows nothing', async () => {
        const calls = stubPc(null, ['pc']);
        const r = render(<FirstBootBanner />);
        await settle();
        expect(notice(r)).toBeNull();
        expect([...calls]).toEqual(['/api/first-boot']);
    });

    it('PAIRING-65: it asks once, on opening: a re-render does not ask again', async () => {
        const calls = stubPc({ reset: true }, ['pc']);
        const r = render(<FirstBootBanner />);
        await settle();
        r.rerender(<FirstBootBanner />);
        await settle();
        expect(calls.filter(u => u === '/api/first-boot')).toHaveLength(1);
    });
});
