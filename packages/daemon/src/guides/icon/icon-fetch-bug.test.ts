import { describe, expect, it, vi } from 'vitest';
import { fetchGuideIcon } from './icon-fetch.js';

/* a throw from the picture code is a bug, not "no icon": it must reach the route's log */
vi.mock('./icon-image.js', () => ({
    iconFromBytes: () => {
        throw new RangeError('a bug in the decoder');
    },
}));

describe('fetchGuideIcon and a bug in the decoder', () => {
    it('GUIDES-12: is not swallowed into a letter tile', async () => {
        const fetchFn = () => Promise.resolve(new Response(new Uint8Array([1, 2, 3])));
        await expect(fetchGuideIcon(fetchFn, 'https://www.ign.com')).rejects.toThrow(
            'a bug in the decoder',
        );
    });
});
