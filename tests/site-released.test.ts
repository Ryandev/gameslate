import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginManifestSchema } from '../packages/sdk/src/plugin-package/manifest.js';
import { sampleFile } from '../packages/sdk/src/game-support/testing/sample-file.js';
import { behind } from '../tools/site-follow.mjs';
import { oneLine } from '../tools/site/github.mjs';
import { newestPlugins, newestRelease, siteData } from '../tools/site/released.mjs';
import { MADE_FROM, SITE_URL } from '../tools/site/shell.mjs';
import { isVersion, readSupport } from '../tools/site/support.mjs';

/* What the published site is made from (docs/specs/site.md, SITE-52, 54): the Mabel that is out, and each
 * plugin's own newest release. */
const ROOT = path.resolve(import.meta.dirname, '..');
const LATEST = 'https://api.github.com/repos/mabelguide/mabelguide/releases/latest';
const gamesAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/tools/site/support.json?ref=refs/tags/${tag}`;

const sdkAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/packages/sdk/package.json?ref=refs/tags/${tag}`;
const SDK = { [sdkAt('v2.6.0')]: { version: '0.60.0' }, [sdkAt('v2.5.0')]: { version: '0.50.0' } };

const out = (version: string, changes: object = {}) => ({
    tag_name: `v${version}`,
    draft: false,
    prerelease: false,
    assets: [{ name: `Mabel-${version}-Setup.exe`, state: 'uploaded' }],
    ...changes,
});

let root = '';
let kept = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-site-released-'));
    fs.mkdirSync(path.join(root, 'release-notes'));
    for (const v of ['2.5.0', '2.6.0'])
        fs.writeFileSync(path.join(root, `release-notes/${v}.md`), '# T\n');
    kept = path.join(root, 'support.json');
    keep('v2.6.0');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const keep = (release: string) =>
    fs.writeFileSync(kept, JSON.stringify({ release, plugins: ['kept here'] }));

/* GitHub with these answers; any other address is one the tool has no business asking */
function github(answers: Record<string, unknown>) {
    const asked: string[] = [];
    const sent: Record<string, string>[] = [];
    const fetch = (url: string, { headers }: { headers: Record<string, string> }) => {
        asked.push(url);
        sent.push(headers);
        const answer = answers[url];
        if (answer instanceof Error) return Promise.reject(answer);
        if (answer instanceof Response) return Promise.resolve(answer);
        if (answer === undefined) return Promise.reject(new Error(`asked for ${url}`));
        return Promise.resolve(Response.json(answer));
    };
    return { asked, sent, fetch };
}
function newest(answers: Record<string, unknown>) {
    const { asked, fetch } = github({ ...SDK, ...answers });
    return { asked, release: newestRelease({ fetch, root, kept }) };
}

describe('the release the site offers', () => {
    it('SITE-52: is the one that is out, with the games kept here when they are that release’s', async () => {
        const { release, asked } = newest({ [LATEST]: out('2.6.0') });
        expect(await release).toEqual({
            version: '2.6.0',
            sdk: '0.60.0',
            support: { release: 'v2.6.0', plugins: ['kept here'] },
        });
        expect(asked).toEqual([LATEST, sdkAt('v2.6.0')]);
    });

    it.each([
        ['bumped but not out, or its release failed', 'v2.6.0'],
        ['between releases', 'main'],
    ])('SITE-52: %s: the one before it, with the games of its own tag', async (_what, here) => {
        keep(here);
        const old = { release: 'v2.5.0', plugins: ['at its tag'] };
        const { release } = newest({ [LATEST]: out('2.5.0'), [gamesAt('v2.5.0')]: old });
        expect(await release).toEqual({ version: '2.5.0', sdk: '0.50.0', support: old });
    });

    it.each<[string, unknown, RegExp]>([
        ['gives no answer', new Error('ENOTFOUND'), /gave no answer for the latest release/],
        ['says no', new Response('{}', { status: 503 }), /answered 503 for the latest release/],
        ['answers no JSON', new Response('<html>'), /answer for the latest release can't be read/],
        ['answers nothing', null, /tag is no version/],
        ['names a draft', out('2.6.0', { draft: true }), /a draft or a prerelease/],
        ['names a prerelease', out('2.6.0', { prerelease: true }), /a draft or a prerelease/],
        ['doesn’t say it is neither', out('2.6.0', { draft: undefined }), /a draft or/],
        ['has no Setup', out('2.6.0', { assets: [] }), /has no Mabel-2\.6\.0-Setup\.exe/],
        [
            'has another version’s Setup',
            out('2.6.0', { assets: [{ name: 'Mabel-2.5.0-Setup.exe', state: 'uploaded' }] }),
            /has no Mabel-2\.6\.0-Setup\.exe/,
        ],
        [
            'has a Setup half uploaded',
            out('2.6.0', { assets: [{ name: 'Mabel-2.6.0-Setup.exe', state: 'starter' }] }),
            /has no Mabel-2\.6\.0-Setup\.exe/,
        ],
        ['names one with no notes here', out('2.7.0'), /no release-notes\/2\.7\.0\.md/],
    ])('SITE-52: GitHub %s: nothing is offered, and why is said', async (_what, answer, why) => {
        await expect(newest({ [LATEST]: answer }).release).rejects.toThrow(why);
    });

    it('SITE-52: the games of its tag must come, and be its own', async () => {
        const at = (games: unknown) =>
            newest({ [LATEST]: out('2.5.0'), [gamesAt('v2.5.0')]: games }).release;
        await expect(at(new Response('', { status: 404 }))).rejects.toThrow(
            /answered 404 for the games of 2\.5\.0/,
        );
        await expect(at({ release: 'v2.4.0' })).rejects.toThrow(/another release's/);
    });

    it('SITE-53: the sdk of the release must come, and be a version', async () => {
        for (const sdk of [{}, { version: 'latest' }, null])
            await expect(
                newest({ [LATEST]: out('2.6.0'), [sdkAt('v2.6.0')]: sdk }).release,
            ).rejects.toThrow(/the sdk of 2\.6\.0 has no version/);
    });

    it.each([
        '2.6.0',
        'v2.6',
        'v2.6.0-rc.1',
        'v2.6.0\nversion=6.6.6',
        'v2.6.0/../../x',
        'v../../package',
        'v2.6.0"><script>',
        'v02.6.0',
        '::error::x',
        ['v2.6.0'],
    ])(
        'SITE-52: a tag that is no version (%j) goes nowhere: no file, no address, no message',
        async tag => {
            const { release, asked } = newest({ [LATEST]: out('2.6.0', { tag_name: tag }) });
            const said = await release.then(
                () => 'taken',
                (e: unknown) => String(e),
            );
            expect(said).toBe("Error: the latest release's tag is no version");
            expect(asked).toEqual([LATEST]);
        },
    );

    it('SITE-52: a version is three plain numbers and nothing after them', () => {
        expect(['0.0.0', '2.6.0', '10.20.30'].every(isVersion)).toBe(true);
        expect(['2.6.0\n', ' 2.6.0', '2.6.0.1', '1e3.0.0', ''].some(isVersion)).toBe(false);
    });
});

describe('the plugins the site lists', () => {
    const PINS = ['one', 'two'].map(id => ({ id, repo: `someone/${id}`, version: '1.0.0' }));
    const latestOf = (id: string) => `https://api.github.com/repos/someone/${id}/releases/latest`;
    const manifestAt = (id: string, v: string) =>
        `https://github.com/someone/${id}/releases/download/v${v}/manifest.json`;
    const outOf = (id: string, v: string, changes: object = {}) => ({
        tag_name: `v${v}`,
        draft: false,
        prerelease: false,
        assets: ['manifest.json', `${id}-${v}.zip`].map(name => ({ name, state: 'uploaded' })),
        ...changes,
    });
    const gameOf = (id: string) => ({ ...sampleFile(), gameId: `${id}-game` });
    const manifestOf = (id: string, v: string, changes: object = {}) => ({
        id,
        name: id,
        version: v,
        sdkApi: 5,
        minSdk: '0.63.0',
        games: [
            {
                id: `${id}-game`,
                title: 'A Game',
                builds: sampleFile().builds.map((b, i) => ({
                    id: b.id,
                    name: `game-${i}`,
                    kind: 'program',
                })),
            },
        ],
        testedWith: ['1.0.0'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        ...changes,
    });
    const FINE = {
        [latestOf('one')]: outOf('one', '1.2.0'),
        [latestOf('two')]: outOf('two', '1.0.0'),
        [manifestAt('one', '1.2.0')]: manifestOf('one', '1.2.0'),
        [manifestAt('two', '1.0.0')]: manifestOf('two', '1.0.0'),
    };
    /* GitHub's program: each repository's tree and its one game's record */
    const ghOf = (records: Record<string, string> = {}) => {
        const asked: string[] = [];
        const gh = (args: string[]) => {
            asked.push(args[1]);
            const id = /^repos\/someone\/(\w+)\//.exec(args[1])?.[1] ?? '';
            if (args[1].includes('/git/trees/')) return 'README.md\nplugin/a/support.json';
            return records[id] ?? JSON.stringify(gameOf(id));
        };
        return { asked, gh };
    };
    const plugins = (changes: Record<string, unknown> = {}, records = {}) =>
        newestPlugins({
            fetch: github({ ...FINE, ...changes }).fetch,
            token: 'T',
            pins: PINS,
            gh: ghOf(records).gh,
        });

    it('SITE-52: are each one’s newest release, whatever the lock pins, read at that release', async () => {
        expect(PluginManifestSchema.safeParse(manifestOf('one', '1.2.0')).error).toBeUndefined();
        const { fetch, asked, sent } = github(FINE);
        const { gh, asked: read } = ghOf();
        const listed = await newestPlugins({ fetch, token: 'T', pins: PINS, gh });
        expect(listed.map(p => [p.id, p.version, p.minSdk])).toEqual([
            ['one', '1.2.0', '0.63.0'],
            ['two', '1.0.0', '0.63.0'],
        ]);
        expect(listed.map(p => p.games.map(g => g.gameId))).toEqual([['one-game'], ['two-game']]);
        expect(listed[0].programs?.map(b => b.name)).toContain('game-0');
        for (const at of read) expect(at).toMatch(/one.*v1\.2\.0|two.*v1\.0\.0/);
        /* the token goes to GitHub's API alone */
        asked.forEach((url, i) =>
            expect('authorization' in sent[i], url).toBe(url.startsWith('https://api.github.com/')),
        );
    });

    it('SITE-52, SITE-53: go beside the Mabel that is out and what it brings, and mix with neither', async () => {
        const { fetch } = github({ ...SDK, ...FINE, [LATEST]: out('2.6.0') });
        const { version, support } = await siteData({
            fetch,
            pins: PINS,
            gh: ghOf().gh,
            root,
            kept,
        });
        expect(version).toBe('2.6.0');
        expect(support).toMatchObject({ release: 'v2.6.0', sdk: '0.60.0', brings: ['kept here'] });
        expect(support.plugins.map(p => p.version)).toEqual(['1.2.0', '1.0.0']);
    });

    it.each<[string, Record<string, unknown>, RegExp]>([
        [
            'has no release',
            { [latestOf('one')]: new Response('', { status: 404 }) },
            /answered 404/,
        ],
        [
            'has only a draft',
            { [latestOf('one')]: outOf('one', '1.2.0', { draft: true }) },
            /draft/,
        ],
        [
            'has only a prerelease',
            { [latestOf('one')]: outOf('one', '1.2.0', { prerelease: true }) },
            /draft or a prerelease/,
        ],
        [
            'has a release with no files yet',
            { [latestOf('one')]: outOf('one', '1.2.0', { assets: [] }) },
            /has no manifest\.json/,
        ],
        [
            'has a tag that is no version',
            { [latestOf('one')]: outOf('one', '1.2.0-rc.1') },
            /is no version/,
        ],
        [
            'gives no manifest',
            { [manifestAt('one', '1.2.0')]: new Error('ENOTFOUND') },
            /no answer for the manifest of 1\.2\.0/,
        ],
        [
            'has a manifest that is no manifest',
            { [manifestAt('one', '1.2.0')]: { id: 'one' } },
            /doesn't fit/,
        ],
        [
            'has a manifest of another plugin',
            { [manifestAt('one', '1.2.0')]: manifestOf('two', '1.2.0') },
            /another release's/,
        ],
        [
            'has a manifest of another version',
            { [manifestAt('one', '1.2.0')]: manifestOf('one', '1.1.0') },
            /another release's/,
        ],
    ])('SITE-52: one that %s stops it, naming it', async (_what, changes, why) => {
        const said = await plugins(changes).then(
            () => 'taken',
            (e: unknown) => String(e),
        );
        expect(said).toMatch(why);
        expect(said).toMatch(/^Error: one: /);
    });

    it('SITE-19, SITE-52: a record that doesn’t fit its plugin stops it: unreadable, of no game, missing, or of a build it doesn’t read', async () => {
        await expect(plugins({}, { one: '{"gameId":"one-game"}' })).rejects.toThrow(/^one: /);
        await expect(plugins({}, { one: JSON.stringify(sampleFile()) })).rejects.toThrow(
            /one: 1\.2\.0 has no support record of one-game/,
        );
        const two = manifestOf('one', '1.2.0');
        two.games.push({ ...two.games[0], id: 'left-out' });
        await expect(plugins({ [manifestAt('one', '1.2.0')]: two })).rejects.toThrow(
            /no support record of left-out/,
        );
        const [build] = sampleFile().builds;
        const odd = { ...gameOf('one'), builds: [{ ...build, id: 'b'.repeat(40) }] };
        await expect(plugins({}, { one: JSON.stringify(odd) })).rejects.toThrow(
            /one-game's record names a build it doesn't read/,
        );
    });

    it('SITE-56: what a release says reaches the run’s log as one short line', () => {
        expect(oneLine(new Error('a\n::error::b\r\u001b[31mc'))).toBe('a ::error::b [31mc');
        expect(oneLine(new Error('x'.repeat(5000)))).toHaveLength(300);
    });

    describe('looking for a newer one', () => {
        const AT = `${SITE_URL}${MADE_FROM}?at=7`;
        const look = (made: unknown, changes = {}) =>
            behind({
                fetch: github({ ...FINE, [AT]: made, ...changes }).fetch,
                pins: PINS,
                now: () => 7,
            });

        it('SITE-54: says nothing while the site has each newest version', async () => {
            expect(await look({ plugins: { two: '1.0.0', one: '1.2.0' } })).toEqual([]);
        });

        it.each<[string, unknown, string[]]>([
            [
                'an older one',
                { plugins: { one: '1.1.0', two: '1.0.0' } },
                ['one: 1.2.0 is out, and the site has 1.1.0'],
            ],
            [
                'a release since taken back',
                { plugins: { one: '1.3.0', two: '1.0.0' } },
                ['one: 1.2.0 is out, and the site has 1.3.0'],
            ],
            [
                'none of a new plugin',
                { plugins: { one: '1.2.0' } },
                ['two: 1.0.0 is out, and the site has none'],
            ],
            [
                'one that is no longer ours',
                { plugins: { one: '1.2.0', two: '1.0.0', old: '1.0.0' } },
                ['the site has a plugin that is no longer ours'],
            ],
            [
                'words in a version’s place',
                { plugins: { one: '\n::error::x', two: '1.0.0' } },
                ['one: 1.2.0 is out, and the site has none'],
            ],
        ])('SITE-54: the site has %s: it is made again', async (_what, made, lines) => {
            expect(await look(made)).toEqual(lines);
        });

        it('SITE-54: a site from before the file is made again, and no answer at all is a failed look', async () => {
            expect(await look(new Response('', { status: 404 }))).toHaveLength(2);
            await expect(look(new Response('', { status: 503 }))).rejects.toThrow(/answered 503/);
            await expect(
                look({}, { [latestOf('two')]: new Response('', { status: 503 }) }),
            ).rejects.toThrow(/^two: GitHub answered 503/);
        });
    });
});

describe('the build', () => {
    it('SITE-52: for publishing, fails without the release or with another’s games', () => {
        const publish = { MABEL_SITE_PUBLISH: '1', MABEL_SITE_SUPPORT: kept };
        for (const MABEL_SITE_RELEASE of [undefined, '', 'v2.6.0', 'main'])
            expect(() => readSupport({ ...publish, MABEL_SITE_RELEASE })).toThrow(
                /must be told which release is out/,
            );
        expect(() => readSupport({ ...publish, MABEL_SITE_RELEASE: '2.5.0' })).toThrow(
            /v2\.6\.0's, and 2\.5\.0 is what is out/,
        );
        /* one release's own games aren't the plugins' newest */
        const ready = { ...publish, MABEL_SITE_RELEASE: '2.6.0' };
        expect(() => readSupport(ready)).toThrow(/lists each plugin's newest release/);
        fs.writeFileSync(kept, JSON.stringify({ release: 'v2.6.0', plugins: [], brings: [] }));
        expect(readSupport(ready).release).toBe('v2.6.0');
    });

    it('SITE-52: otherwise takes the version kept here and needs no network', () => {
        const here = JSON.parse(
            fs.readFileSync(path.join(ROOT, 'tools/site/support.json'), 'utf8'),
        );
        expect(readSupport({})).toEqual(here);
        expect(readSupport({ MABEL_SITE_PUBLISH: '', MABEL_SITE_SUPPORT: '' })).toEqual(here);
    });

    it('SITE-28, SITE-52: whether it may be published is asked with the release in hand, or refused', () => {
        const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/site/ready.mjs')], {
            env: { PATH: process.env.PATH },
            encoding: 'utf8',
        });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('must be told which release is out');
    });
});
