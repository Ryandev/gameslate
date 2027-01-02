import { createHash } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
    lockEntry,
    manifestCopy,
    parsePins,
    pinAll,
    pinnedFiles,
    pinnedLock,
    releaseZip,
    requireLicence,
    requireManifest,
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

    describe('RELPLUG-11: several pins in one call', () => {
        const never = { url: '', sha256: '', version: '0.0.0' };
        const three = {
            plugins: [
                ...lock.plugins,
                { ...never, id: 'first', repo: 'Owner/first' },
                { ...never, id: 'second', repo: 'Owner/second' },
            ],
        };
        const release = (id: string, version: string) => ({
            id,
            version,
            zipBytes,
            shaFileText: sha,
            entryNames: [`${id}/LICENSE`, `${id}/manifest.json`],
            manifestText: JSON.stringify({ id, version }),
        });
        /* the two never pinned have no copy yet */
        const copies: Record<string, string> = {
            n64: '{"id":"n64","version":"0.1.0"}',
            other: '{"id":"other","version":"1.0.0"}',
        };
        const pin = (...ids: string[]) =>
            pinnedFiles(
                three,
                ids.map(id => release(id, '2.0.0')),
                id => copies[id],
            );
        const IndexSchema = z.object({
            plugins: z.array(
                z.object({ id: z.string(), manifest: z.object({ version: z.string() }) }),
            ),
        });
        const versions = (index: string) =>
            IndexSchema.parse(JSON.parse(index)).plugins.map(p => [p.id, p.manifest.version]);

        it.each([
            [['n64', 'first', 'second']],
            [['first', 'second', 'n64']],
            [['second', 'n64', 'first']],
        ])('takes a first pin anywhere among them: %j', ids => {
            const files = pin(...ids);
            expect(files.lock.plugins.map(p => p.version)).toEqual([
                '2.0.0',
                '1.0.0',
                '2.0.0',
                '2.0.0',
            ]);
            expect(Object.keys(files.copies).sort()).toEqual(['first', 'n64', 'second']);
            expect(versions(files.index)).toEqual([
                ['n64', '2.0.0'],
                ['other', '1.0.0'],
                ['first', '2.0.0'],
                ['second', '2.0.0'],
            ]);
        });

        it('names a plugin of the lock that was never pinned and is left out', () => {
            expect(() => pin('n64', 'first')).toThrow(
                '"second" was never pinned, so it has no manifest copy: name it too',
            );
        });

        it.each([
            ['no licence', { entryNames: [] }, /no second\/LICENSE/],
            ['another hash', { shaFileText: '0'.repeat(64) }, /its \.sha256 says/],
            ['another manifest', { manifestText: '{"id":"n64"}' }, /says n64/],
        ])('gives nothing to write when the last has %s', (_, broken, why) => {
            const bad = { ...release('second', '2.0.0'), ...broken };
            const all = [release('first', '2.0.0'), bad];
            expect(() => pinnedFiles(three, all, id => copies[id])).toThrow(why);
        });

        /* the calls as they come: what is left at the end can't tell a write that was too early */
        const calls: string[] = [];
        const run = (releases: Record<string, () => ReturnType<typeof release>>) => {
            calls.length = 0;
            return pinAll(['first@2.0.0', 'second@2.0.0'], {
                download: (repo, { id }) => {
                    calls.push(`download ${repo}`);
                    return (releases[id] ?? (() => release(id, '2.0.0')))();
                },
                read: file => {
                    const name = path.basename(file, '.json');
                    return name === 'plugins.lock' ? JSON.stringify(three) : copies[name];
                },
                write: file => void calls.push(`write ${path.basename(file)}`),
            });
        };
        const DOWNLOADS = ['download Owner/first', 'download Owner/second'];

        it('downloads every release before the first write, then writes each file once', () => {
            expect(run({})).toEqual([`pinned first 2.0.0 ${sha}`, `pinned second 2.0.0 ${sha}`]);
            expect(calls).toEqual([
                ...DOWNLOADS,
                'write plugins.lock.json',
                'write first.json',
                'write second.json',
                'write known-plugins.json',
            ]);
        });

        it.each([
            ['can’t be downloaded', () => expect.unreachable('no such release')],
            ['has no licence', () => ({ ...release('second', '2.0.0'), entryNames: [] })],
        ])('writes nothing when the last %s', (_, second) => {
            expect(() => run({ second })).toThrow();
            expect(calls).toEqual(DOWNLOADS);
        });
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

describe("RELPLUG-14: a plugin's first pin adds its entry to the lock", () => {
    const manifestText = JSON.stringify({ id: 'newest', version: '0.1.0' });
    const download = (repo: string, { id, version }: { id: string; version: string }) => ({
        id,
        version,
        zipBytes,
        shaFileText: sha,
        entryNames: [`${id}/LICENSE`, `${id}/manifest.json`],
        manifestText,
        repo,
    });
    const FIRST = ['--first', 'newest=Owner/mabelguide-newest', 'newest@0.1.0'];
    const run = (argv: string[], held = lock) => {
        const written: Record<string, string> = {};
        const downloaded: string[] = [];
        const lines = pinAll(argv, {
            download: (repo, pin) => {
                downloaded.push(repo);
                return download(repo, pin);
            },
            read: file => {
                const name = path.basename(file);
                if (name === 'plugins.lock.json') return JSON.stringify(held);
                const copies: Record<string, string> = {
                    'n64.json': '{"id":"n64","version":"0.1.0"}',
                    'other.json': '{"id":"other","version":"1.0.0"}',
                };
                return copies[name];
            },
            write: (file, text) => void (written[path.basename(file)] = text),
        });
        return { lines, written, downloaded };
    };
    const entriesOf = (text: string | undefined) =>
        z
            .object({ plugins: z.array(z.object({ id: z.string() }).passthrough()) })
            .parse(JSON.parse(text ?? '{}')).plugins;

    it('RELPLUG-14: reads --first <id>=<owner>/<repo> beside the pins, and refuses a bad one', () => {
        expect(parsePins(FIRST)).toEqual([
            { id: 'newest', version: '0.1.0', first: 'Owner/mabelguide-newest' },
        ]);
        expect(parsePins(['n64@1.0.0', ...FIRST])).toHaveLength(2);
        for (const bad of ['newest', 'newest=Owner', 'newest=a/b/c', '=Owner/x', 'newest= /x'])
            expect(() => parsePins(['--first', bad, 'newest@0.1.0'])).toThrow(
                /is not <id>=<owner>\/<repo>/,
            );
        /* RELPLUG-13: `.` and `..` are no owner and no repo */
        for (const bad of ['a/..', '../a', './a', 'a/.', '../..', './.'])
            expect(() => parsePins(['--first', `newest=${bad}`, 'newest@0.1.0'])).toThrow(
                /is not <id>=<owner>\/<repo>/,
            );
        expect(() => parsePins(['--first'])).toThrow(/is not <id>=<owner>\/<repo>/);
        expect(() => parsePins(['--first', 'other=Owner/x', 'newest@0.1.0'])).toThrow(
            /--first names "other", which is not pinned here/,
        );
    });

    it('RELPLUG-14: adds the entry in id order, with the zip as it pins, and a copy of its manifest', () => {
        const { lines, written, downloaded } = run(FIRST);
        expect(downloaded).toEqual(['Owner/mabelguide-newest']);
        expect(lines).toEqual([`pinned newest 0.1.0 ${sha}`]);
        expect(entriesOf(written['plugins.lock.json']).map(entry => entry.id)).toEqual([
            'n64',
            'newest',
            'other',
        ]);
        expect(entriesOf(written['plugins.lock.json'])[1]).toEqual({
            id: 'newest',
            repo: 'Owner/mabelguide-newest',
            version: '0.1.0',
            url: 'https://github.com/Owner/mabelguide-newest/releases/download/v0.1.0/newest-0.1.0.zip',
            sha256: sha,
        });
        expect(JSON.parse(written['newest.json'] ?? '')).toEqual(JSON.parse(manifestText));
        expect(entriesOf(written['known-plugins.json']).map(entry => entry.id)).toContain('newest');
    });

    it('RELPLUG-14: a plugin the lock holds is refused with --first, and nothing is written', () => {
        const held = { plugins: [...lock.plugins, { ...lock.plugins[0], id: 'newest' }] };
        const written: string[] = [];
        expect(() =>
            pinAll(FIRST, {
                download,
                read: file => (file.endsWith('.lock.json') ? JSON.stringify(held) : undefined),
                write: file => void written.push(file),
            }),
        ).toThrow(/"newest" is already in plugins.lock.json: pin it without --first/);
        expect(written).toEqual([]);
    });

    it('RELPLUG-14: an id the lock lacks and --first leaves out is refused, naming --first', () => {
        expect(() => run(['newest@0.1.0'])).toThrow(
            /no plugin "newest".*known ids: n64, other.*--first <id>=<owner>\/<repo>/,
        );
    });

    it('RELPLUG-14: a zip with no manifest is refused, saying the core keeps a copy of it', () => {
        const release = { id: 'newest', version: '0.1.0' };
        expect(() => requireManifest(['newest/LICENSE', ''], release)).toThrow(
            /newest 0\.1\.0 holds no newest\/manifest.json.*copy/,
        );
        expect(() => requireManifest(['newest/manifest.json'], release)).not.toThrow();
        expect(() =>
            pinnedFiles(
                lock,
                [{ ...download('Owner/x', release), id: 'n64', entryNames: ['n64/LICENSE'] }],
                () => undefined,
            ),
        ).toThrow(/holds no n64\/manifest.json/);
    });
});
