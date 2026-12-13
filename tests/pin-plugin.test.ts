import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { manifestCopy, pinnedLock, releaseZip, statedSha256 } from '../tools/pin-plugin.mjs';

const zipBytes = Buffer.from('a release zip');
const sha = createHash('sha256').update(zipBytes).digest('hex');
const lock = {
    plugins: [
        { id: 'n64', repo: 'Owner/gameslate-n64', version: '0.1.0', url: 'old', sha256: 'old' },
        { id: 'other', repo: 'Owner/other', version: '1.0.0', url: 'u', sha256: 's' },
    ],
};

describe('pin-plugin', () => {
    it('pins the version, its url and the zip hash when the .sha256 agrees', () => {
        const next = pinnedLock(lock, {
            id: 'n64',
            version: '0.2.0',
            zipBytes,
            shaFileText: `${sha}  n64-0.2.0.zip\n`,
        });
        expect(next.plugins[0]).toEqual({
            id: 'n64',
            repo: 'Owner/gameslate-n64',
            version: '0.2.0',
            url: 'https://github.com/Owner/gameslate-n64/releases/download/v0.2.0/n64-0.2.0.zip',
            sha256: sha,
        });
        expect(next.plugins[1]).toEqual(lock.plugins[1]);
    });

    it.each([
        ['an empty .sha256 (the 2026-12-12 slip)', ''],
        ['a .sha256 that holds no hash', 'not a hash'],
        ['a .sha256 for another file', `${'0'.repeat(64)}  n64-0.2.0.zip`],
    ])('refuses %s', (_, shaFileText) => {
        expect(() =>
            pinnedLock(lock, { id: 'n64', version: '0.2.0', zipBytes, shaFileText }),
        ).toThrow();
    });

    it('refuses a plugin the lock does not hold', () => {
        expect(() =>
            pinnedLock(lock, { id: 'nope', version: '1.0.0', zipBytes, shaFileText: sha }),
        ).toThrow(/no plugin "nope"/);
    });

    it('finds the one zip for the version, and refuses a release without it or its .sha256', () => {
        expect(
            releaseZip(['manifest.json', 'n64-0.2.0.zip', 'n64-0.2.0.zip.sha256'], 'n64', '0.2.0'),
        ).toBe('n64-0.2.0.zip');
        expect(() => releaseZip(['n64-0.1.0.zip', 'n64-0.1.0.zip.sha256'], 'n64', '0.2.0')).toThrow(
            /no n64-0.2.0.zip/,
        );
        expect(() => releaseZip(['n64-0.2.0.zip'], 'n64', '0.2.0')).toThrow(/sha256/);
    });

    it('reads the first word of a .sha256 file as the hash', () => {
        expect(statedSha256(`${sha}  x.zip\n`)).toBe(sha);
        expect(() => statedSha256('   ')).toThrow();
    });

    it("copies the zip's manifest for the release it pins, in the copies' layout", () => {
        const text = JSON.stringify({ id: 'n64', version: '1.2.0', sdkApi: 5 });
        expect(manifestCopy(text, { id: 'n64', version: '1.2.0' })).toBe(
            '{\n    "id": "n64",\n    "version": "1.2.0",\n    "sdkApi": 5\n}\n',
        );
    });

    it('refuses a manifest that names another plugin or version', () => {
        const text = JSON.stringify({ id: 'n64', version: '1.1.0' });
        expect(() => manifestCopy(text, { id: 'n64', version: '1.2.0' })).toThrow(
            /says n64 1.1.0, not n64 1.2.0/,
        );
        expect(() => manifestCopy(text, { id: 'idtech1', version: '1.1.0' })).toThrow(
            /not idtech1/,
        );
    });
});
