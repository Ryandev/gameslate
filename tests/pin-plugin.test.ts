import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    lockEntry,
    manifestCopy,
    parsePins,
    pinnedLock,
    releaseZip,
    requireLicence,
    statedSha256,
} from '../tools/pin-plugin.mjs';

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

    it('lists the known ids when refusing one', () => {
        expect(() =>
            pinnedLock(lock, { id: 'nope', version: '1.0.0', zipBytes, shaFileText: sha }),
        ).toThrow(/no plugin "nope" \(known ids: n64, other\)$/);
    });

    it('names the id when given a repo name without its gameslate- prefix, and never pins it', () => {
        const repoNamed = {
            plugins: [
                ...lock.plugins,
                {
                    id: 'perfect-dark',
                    repo: 'Owner/gameslate-perfectdark',
                    version: '0.5.2',
                    url: 'u',
                    sha256: 's',
                },
            ],
        };
        expect(() => lockEntry(repoNamed, 'perfectdark')).toThrow(
            'plugins.lock.json has no plugin "perfectdark"; did you mean "perfect-dark" (repo gameslate-perfectdark)? (known ids: n64, other, perfect-dark)',
        );
        expect(() =>
            pinnedLock(repoNamed, {
                id: 'perfectdark',
                version: '0.5.3',
                zipBytes,
                shaFileText: sha,
            }),
        ).toThrow(/did you mean "perfect-dark"/);
        expect(lockEntry(repoNamed, 'perfect-dark').repo).toBe('Owner/gameslate-perfectdark');
    });

    it.each([
        ['Owner/gameslate-perfectdark', 'gameslate-perfectdark'],
        ['mabelguide/mabelguide-perfectdark', 'mabelguide-perfectdark'],
    ])('RELPLUG-09: the hint finds and names the repo %s', (repo, name) => {
        const moved = {
            plugins: [{ id: 'perfect-dark', repo, version: '0.5.2', url: 'u', sha256: 's' }],
        };
        expect(() => lockEntry(moved, 'perfectdark')).toThrow(
            `did you mean "perfect-dark" (repo ${name})?`,
        );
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

    it('takes the old <id> <version> form', () => {
        expect(parsePins(['n64', '0.158.1'])).toEqual([{ id: 'n64', version: '0.158.1' }]);
    });

    it('takes several <id>@<version> pins in one call, in order', () => {
        expect(parsePins(['gamecube@0.8.18', 'shipofharkinian@0.8.5', 'ps1@0.4.2'])).toEqual([
            { id: 'gamecube', version: '0.8.18' },
            { id: 'shipofharkinian', version: '0.8.5' },
            { id: 'ps1', version: '0.4.2' },
        ]);
        expect(parsePins(['n64@1.0.0', 'ps1@2.0.0'])).toHaveLength(2);
    });

    it.each([
        /* zsh passing an "id version" pair as one word (2026-12-16) */
        [['gamecube 0.8.18'], 'gamecube 0.8.18'],
        [['gamecube@0.8.18', 'ps1'], 'ps1'],
        [['gamecube@v0.8.18'], 'gamecube@v0.8.18'],
        [['gamecube@0.8'], 'gamecube@0.8'],
        [['@0.8.18'], '@0.8.18'],
        [['n64@1.0.0@2'], 'n64@1.0.0@2'],
        [['n64', '0.158.1', 'ps1'], 'n64'],
    ])('refuses a malformed pin, naming it: %j', (argv, named) => {
        expect(() => parsePins(argv)).toThrow(`"${named}" is not <id>@<version>`);
    });

    it('refuses no pins and a plugin named twice', () => {
        expect(() => parsePins([])).toThrow(/usage/);
        expect(() => parsePins(['n64@1.0.0', 'n64@1.0.1'])).toThrow(/"n64" is named twice/);
    });

    it("LICENCE-05: refuses a zip without the plugin's own licence, naming the way out", () => {
        const release = { id: 'n64', version: '1.2.0' };
        const without = ['n64/manifest.json', 'n64/THIRD_PARTY_LICENSES.txt', 'other/LICENSE', ''];
        expect(() => requireLicence(without, release)).toThrow(
            /n64 1\.2\.0 holds no n64\/LICENSE.*0\.52\.0/,
        );
        expect(() => requireLicence([...without, 'n64/LICENSE'], release)).not.toThrow();
    });
});
