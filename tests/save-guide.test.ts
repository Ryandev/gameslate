import { describe, expect, it } from 'vitest';
import { checkOutDir, isChallenge, pageSlug, pickLinks } from '../tools/save-guide.mjs';

describe('save-guide', () => {
    it('names a page by its path', () => {
        expect(pageSlug('https://example.com/guides/wind-waker/chapter-3.html#top')).toBe(
            'guides-wind-waker-chapter-3',
        );
        expect(pageSlug('https://example.com/')).toBe('index');
        expect(pageSlug('https://example.com/faq?page=2')).toBe('faq-page-2');
    });

    it.each([
        [403, 'Forbidden', true],
        [429, 'Wind Waker', true],
        [200, 'Just a moment...', true],
        [200, 'Wind Waker walkthrough', false],
    ])('status %i titled %s is a check page: %s', (status, title, want) => {
        expect(isChallenge(status, title)).toBe(want);
    });

    it('keeps matching links once each, absolute, without fragments', () => {
        const hrefs = [
            '/ww/ch-1',
            '/ww/ch-1#a',
            'https://other.com/ww/ch-2',
            '/ww/ch-2',
            'javascript:void(0)',
            '/about',
        ];
        expect(pickLinks(hrefs, /example\.com\/ww\//, 'https://example.com/ww/')).toEqual([
            'https://example.com/ww/ch-1',
            'https://example.com/ww/ch-2',
        ]);
    });

    it('saves only inside a private/ folder', () => {
        expect(() => checkOutDir('/home/user/repo/private/game/sources/site')).not.toThrow();
        expect(() => checkOutDir('/home/user/repo/docs/site')).toThrow(/private/);
    });
});
