// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { useCloseUp, type CloseUpFeed } from './useCloseUp.js';

const closeUp = {
    from: 2,
    cells: {
        mid: { box: [350, 200, 100, 100], images: [{ id: 'mid-100', width: 100, height: 100 }] },
    },
} as never;
const camera: CloseUpFeed['camera'] = {
    onFrame: () => () => undefined,
    screenView: () => ({
        zoom: 3,
        cssPixelsPerUnit: 1,
        view: { x: 300, y: 150, width: 200, height: 200 },
    }),
};
const feedOf = (over: Partial<CloseUpFeed> = {}): CloseUpFeed => ({
    camera,
    floorKey: 'f1',
    closeUp,
    cellView: () => 'shown',
    mode: 'render',
    tilted: false,
    built: new Set(['mid-100']),
    urlOf: id => `/maps/${id}.webp`,
    ...over,
});

const decodes: Array<() => void> = [];
const failures: Array<() => void> = [];
/* what every render of the page was handed, by cell */
const seen: string[][] = [];
function Probe({ feed }: { feed: CloseUpFeed }) {
    seen.push(useCloseUp(feed).map(p => p.cell));
    return null;
}

beforeEach(() => {
    decodes.length = 0;
    failures.length = 0;
    seen.length = 0;
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined }));
    class FakeImage {
        constructor() {
            const img = document.createElement('img');
            Object.defineProperty(img, 'decode', {
                value: () =>
                    new Promise<void>((ok, fail) => {
                        decodes.push(ok);
                        failures.push(() => fail(new Error('no')));
                    }),
            });
            return img;
        }
    }
    vi.stubGlobal('Image', FakeImage);
});
afterEach(() => vi.unstubAllGlobals());

describe('MAP-611: a picture is drawn only for a room the spoiler level shows', () => {
    it('MAP-611: the render that sees a room hidden already has no picture for it', async () => {
        const view = render(<Probe feed={feedOf()} />);
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        expect(seen.at(-1)).toEqual(['mid']);
        seen.length = 0;
        view.rerender(<Probe feed={feedOf({ cellView: () => 'masked' })} />);
        expect(seen[0]).toEqual([]);
    });
});

describe('MAP-628: the loader never plans from a frame older than the camera', () => {
    afterEach(() => vi.useRealTimers());

    it('MAP-628: a retry due after the zoom moved, before any camera frame, asks for nothing until the zoom is still', async () => {
        vi.useFakeTimers();
        let zoom = 3;
        const live: CloseUpFeed['camera'] = {
            onFrame: () => () => undefined,
            screenView: () => ({
                zoom,
                cssPixelsPerUnit: 1,
                view: { x: 300, y: 150, width: 200, height: 200 },
            }),
        };
        render(<Probe feed={feedOf({ camera: live })} />);
        expect(decodes).toHaveLength(1);
        await act(async () => {
            failures[0]?.();
            await Promise.resolve();
        });
        /* the zoom moves 10 ms before the retry is due, and no camera frame is announced */
        act(() => void vi.advanceTimersByTime(990));
        zoom = 4;
        act(() => void vi.advanceTimersByTime(10));
        expect(decodes).toHaveLength(1);
        /* once the zoom has been still, it asks */
        act(() => void vi.advanceTimersByTime(150));
        expect(decodes).toHaveLength(2);
    });
});
