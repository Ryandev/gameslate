import { describe, expect, it } from 'vitest';
import { pinFor } from '../testing/first-start-rig.js';
import { CREDENTIALS_SENTENCE, GITHUB_ADDRESS_SENTENCE, resolveAddress } from './address.js';
import { latestManifestUrl } from './known-plugins.js';

/* PLUGINS-104: what Add by address turns the text into, with nothing fetched */

const index = [pinFor('demo').entry];

describe('PLUGINS-104: an address is turned into a link', () => {
    it('a repository address becomes its manifest link, and names its host', () => {
        expect(resolveAddress('https://github.com/x/mabel-thing', index)).toEqual({
            url: 'https://github.com/x/mabel-thing/releases/latest/download/manifest.json',
            host: 'github.com',
            ours: undefined,
        });
        expect(resolveAddress('  https://github.com/a.b/c-d_e ', index).url).toBe(
            latestManifestUrl('a.b/c-d_e'),
        );
    });

    it.each([
        'https://github.com/x/y?tab=readme',
        'https://github.com/x/y#readme',
        'https://github.com/x/y?',
        'https://github.com/x/y#',
        'https://github.com:444/x/y',
        'https://github.com/x/y/releases/latest/download/manifest.json?a=1',
    ])('refuses %s with the fixed sentence', text => {
        expect(() => resolveAddress(text, index)).toThrow(GITHUB_ADDRESS_SENTENCE);
    });

    it.each([
        'https://me:pw@github.com/x/y',
        'https://me@example.com/m.json',
        'https://me:pw@example.com/m.json',
    ])('refuses credentials in %s', text => {
        expect(() => resolveAddress(text, index)).toThrow(CREDENTIALS_SENTENCE);
    });

    it('makes no manifest link from a repository path of dots only', () => {
        expect(resolveAddress('https://github.com/./y', index).url).not.toContain('latest');
    });

    it('a full manifest link elsewhere stays as it is', () => {
        expect(resolveAddress('https://example.com/p/manifest.json?v=1', index)).toEqual({
            url: 'https://example.com/p/manifest.json?v=1',
            host: 'example.com',
            ours: undefined,
        });
        const full = 'https://github.com/x/y/releases/download/v1.0.0/manifest.json';
        expect(resolveAddress(full, index).url).toBe(full);
    });

    it("one of ours is the index's, by its repository address or its manifest link", () => {
        for (const text of ['https://github.com/O/mabel-demo', latestManifestUrl('o/mabel-demo')]) {
            const r = resolveAddress(text, index);
            expect(r.ours?.id).toBe('demo');
            expect(r.url).toBe(latestManifestUrl('o/mabel-demo'));
        }
    });
});
