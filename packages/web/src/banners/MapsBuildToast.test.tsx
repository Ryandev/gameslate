import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { MapsBuildToast, MapsBuildToastSlot } from './MapsBuildToast.js';

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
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
    ...over,
});

describe('the map build in the notification area', () => {
    it('MAP-53: while the parts build it says "Building maps: N of M" with a bar of the same, once', () => {
        const t = render(<MapsBuildToast job={job()} />);
        expect(t.text()).toContain('Building maps: 7 of 38');
        const bar = t.container.querySelector('[role=progressbar]');
        expect(bar?.getAttribute('aria-valuenow')).toBe('7');
        expect(bar?.getAttribute('aria-valuemax')).toBe('38');
        expect(bar?.getAttribute('aria-valuetext')).toBe('Building maps: 7 of 38');
        expect(bar?.querySelector('span')?.getAttribute('style')).toContain('width: 18%');
        expect(t.container.querySelectorAll('[data-testid=map-build-progress]')).toHaveLength(1);
        t.unmount();
        /* the count moves with the job */
        const later = render(<MapsBuildToast job={job({ done: 30 })} />);
        expect(later.text()).toContain('Building maps: 30 of 38');
    });

    it('MAP-320: a gentle build says it builds slowly while the player plays, and that it rests', () => {
        const slow = render(<MapsBuildToast job={job({ done: 296, total: 388, gentle: true })} />);
        expect(slow.text()).toContain('Building slowly while you play: 296 of 388');
        expect(slow.text()).not.toContain('Building maps');
        expect(slow.text()).not.toContain('resting');
        const bar = slow.container.querySelector('[role=progressbar]');
        expect(bar?.getAttribute('aria-valuetext')).toBe(
            'Building slowly while you play: 296 of 388',
        );
        slow.unmount();
        const resting = render(
            <MapsBuildToast job={job({ done: 296, total: 388, gentle: true, resting: true })} />,
        );
        expect(resting.text()).toContain('Building slowly while you play: 296 of 388 · resting');
        resting.unmount();
        /* not gentle: as it was, whatever else the status says */
        const full = render(<MapsBuildToast job={job({ done: 7, total: 38, resting: true })} />);
        expect(full.text()).toContain('Building maps: 7 of 38');
        expect(full.text()).not.toContain('slowly');
    });

    it('MAP-53: nothing before the run has listed its parts, and nothing once it has ended or when there is none', () => {
        for (const j of [
            job({ total: 0, done: 0 }),
            job({ state: 'done', done: 38 }),
            job({ state: 'cancelled' }),
            null,
        ]) {
            const t = render(<MapsBuildToast job={j} />);
            expect(t.container.innerHTML).toBe('');
            t.unmount();
        }
    });

    it('MAP-53: a build that failed says why until it is dismissed, with no bar', () => {
        const t = render(<MapsBuildToast job={job({ state: 'failed', error: 'no WAD' })} />);
        expect(t.text()).toContain('The maps could not be built: no WAD');
        expect(t.container.querySelector('[role=progressbar]')).toBeNull();
        t.unmount();
        const counted = render(<MapsBuildToast job={job({ state: 'failed', failed: 38 })} />);
        expect(counted.text()).toContain('The maps could not be built: 38 of 38 parts failed');
        const close = counted.container.querySelector('button');
        act(() => close?.click());
        expect(counted.container.innerHTML).toBe('');
    });
});

describe('a failed build in the notification area, on every tab the Map included', () => {
    it("MAP-119: gives the first part's reason and says the maps shown are the earlier ones", () => {
        const t = render(
            <MapsBuildToast
                job={job({
                    state: 'failed',
                    failed: 34,
                    built: 0,
                    earlierMaps: true,
                    failures: [{ label: 'Picture', error: 'a webp image, but png' }],
                })}
            />,
        );
        expect(t.text()).toContain(
            'The maps could not be built: Picture: a webp image, but png (and 33 more). ' +
                'The maps shown are from the earlier build.',
        );
    });
});

describe('a failed build that left no earlier maps shown', () => {
    const toast = (over: Partial<JobStatus>) =>
        render(
            <MapsBuildToast job={job({ state: 'failed', built: 0, failed: 5, ...over })} />,
        ).text();

    it('MAP-119: a first build, or one that built some parts, does not say the earlier maps are shown', () => {
        for (const over of [{ earlierMaps: false }, {}, { earlierMaps: true, built: 2 }]) {
            expect(toast(over)).toContain('The maps could not be built: 5 of 38 parts failed.');
            expect(toast(over)).not.toContain('earlier build');
        }
        expect(toast({ earlierMaps: true })).toContain(
            'The maps shown are from the earlier build.',
        );
    });
});

describe('the toast for the game on screen', () => {
    const plugins = (j: object | null) => ({
        plugins: [],
        job: j,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        switchesProblem: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
    });
    const settle = () =>
        act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    afterEach(() => vi.unstubAllGlobals());

    it("MAP-53: shows this game's running build on any page, never another game's, and asks the PC for none when its maps are not built here", async () => {
        const fetchFn = vi.fn(() =>
            Promise.resolve(new Response(JSON.stringify(plugins(job({ gameId: 'g' }))))),
        );
        vi.stubGlobal('fetch', fetchFn);
        const m = (gameId: string, buildsAssets: boolean) =>
            ({ gameId, pack: { buildsAssets } }) as unknown as Parameters<
                typeof MapsBuildToastSlot
            >[0]['m'];
        const mine = render(<MapsBuildToastSlot m={m('g', true)} mayChange />);
        await settle();
        expect(mine.text()).toContain('Building maps: 7 of 38');
        mine.unmount();
        const other = render(<MapsBuildToastSlot m={m('other', true)} mayChange />);
        await settle();
        expect(other.container.innerHTML).toBe('');
        other.unmount();
        fetchFn.mockClear();
        const none = render(<MapsBuildToastSlot m={m('g', false)} mayChange />);
        await settle();
        expect(fetchFn).not.toHaveBeenCalled();
        expect(none.container.innerHTML).toBe('');
    });
});
