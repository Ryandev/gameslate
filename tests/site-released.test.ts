import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Misfit } from '../tools/site/github.mjs';
import { needsNext } from '../tools/site/reach.mjs';
import { newestRelease, runGh, siteData } from '../tools/site/released.mjs';
import { isVersion, readSupport } from '../tools/site/support.mjs';

/* What the published site offers of Mabel (docs/specs/site.md, SITE-52): the release that is out. The plugins
 * beside it are site-plugins-out.test.ts's. */
const ROOT = path.resolve(import.meta.dirname, '..');
const LATEST = 'https://api.github.com/repos/mabelguide/mabelguide/releases/latest';
const gamesAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/tools/site/support.json?ref=refs/tags/${tag}`;

const sdkAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/packages/sdk/package.json?ref=refs/tags/${tag}`;
const SDK = { [sdkAt('v2.6.0')]: { version: '0.60.0' }, [sdkAt('v2.5.0')]: { version: '0.50.0' } };
/* the core's list of Windows programs at a tag (SITE-61), as the release had it */
const programsAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/packages/daemon/src/attach/windows-programs.json?ref=refs/tags/${tag}`;
const WINDOWS = [{ buildId: 'b-one' }, { buildId: 'b-two' }];
/* the plugins' list the core ships at a tag (SITE-63), as the release had it */
const manifestAt = (tag: string) =>
    `https://api.github.com/repos/mabelguide/mabelguide/contents/packages/daemon/src/install/known-plugins.json?ref=refs/tags/${tag}`;
const BUILD = { id: 'p-one', name: 'Game.exe', kind: 'program' };
const KNOWN = { plugins: [{ id: 'x', manifest: { games: [{ builds: [BUILD] }] } }] };
const PROGRAMS = {
    [programsAt('v2.6.0')]: WINDOWS,
    [programsAt('v2.5.0')]: WINDOWS,
    [manifestAt('v2.6.0')]: KNOWN,
    [manifestAt('v2.5.0')]: KNOWN,
};
/* a games list in the format the code reads (SITE-60) */
const listOf = (release: string) => ({
    release,
    plugins: [
        {
            id: 'snes',
            repo: 'someone/snes',
            version: '1.0.0',
            games: [
                {
                    gameId: 'g',
                    title: 'G',
                    builds: [{ id: 'b', label: 'L', verification: 'unit_only' }],
                    features: { yes: ['map.outline'], partial: {}, no: [], na: [] },
                },
            ],
        },
    ],
});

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
    const fetch = (url: string) => {
        asked.push(url);
        const answer = answers[url];
        if (answer instanceof Error) return Promise.reject(answer);
        if (answer instanceof Response) return Promise.resolve(answer);
        if (answer === undefined) return Promise.reject(new Error(`asked for ${url}`));
        return Promise.resolve(Response.json(answer));
    };
    return { asked, fetch };
}
function newest(answers: Record<string, unknown>) {
    const { asked, fetch } = github({ ...SDK, ...PROGRAMS, ...answers });
    return { asked, release: newestRelease({ fetch, root, kept }) };
}

describe('the release the site offers', () => {
    it('SITE-52: is the one that is out, with the games kept here when they are that release’s', async () => {
        const { release, asked } = newest({ [LATEST]: out('2.6.0') });
        expect(await release).toEqual({
            version: '2.6.0',
            sdk: '0.60.0',
            support: { release: 'v2.6.0', plugins: ['kept here'] },
            windowsBuilds: ['b-one', 'b-two'],
            manifestBuilds: [BUILD],
        });
        expect(asked).toEqual([
            LATEST,
            sdkAt('v2.6.0'),
            programsAt('v2.6.0'),
            manifestAt('v2.6.0'),
        ]);
    });

    it.each([
        ['bumped but not out, or its release failed', 'v2.6.0'],
        ['between releases', 'main'],
    ])('SITE-52: %s: the one before it, with the games of its own tag', async (_what, here) => {
        keep(here);
        const old = listOf('v2.5.0');
        const { release } = newest({ [LATEST]: out('2.5.0'), [gamesAt('v2.5.0')]: old });
        expect(await release).toEqual({
            version: '2.5.0',
            sdk: '0.50.0',
            support: old,
            windowsBuilds: ['b-one', 'b-two'],
            manifestBuilds: [BUILD],
        });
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
        await expect(at('x')).rejects.toThrow(/another release's/);
        await expect(at({ ...listOf('v2.5.0'), release: 'v2.4.0' })).rejects.toThrow(
            /another release's/,
        );
    });

    /* 2.5.0's real list: its games have no `features` at all */
    const v250 = () => {
        const list = listOf('v2.5.0');
        return {
            ...list,
            plugins: list.plugins.map(p => ({
                ...p,
                games: p.games.map(({ features: _features, ...g }) => ({
                    ...g,
                    path: 'plugin/g/README.md',
                })),
            })),
        };
    };
    it.each<[string, (list: ReturnType<typeof listOf>) => unknown, RegExp]>([
        [
            'features that are a string',
            l => ({
                ...l,
                plugins: [
                    { ...l.plugins[0], games: [{ ...l.plugins[0]?.games[0], features: 'x' }] },
                ],
            }),
            /plugins\.0\.games\.0\.features/,
        ],
        [
            'features in another shape',
            l => ({
                ...l,
                plugins: [
                    { ...l.plugins[0], games: [{ ...l.plugins[0]?.games[0], features: [] }] },
                ],
            }),
            /plugins\.0\.games\.0\.features/,
        ],
        [
            'a "no" whose notes are no map of text (SITE-64)',
            list => ({
                ...list,
                plugins: [
                    {
                        ...list.plugins[0],
                        games: [
                            {
                                ...list.plugins[0]?.games[0],
                                features: { yes: [], partial: {}, no: [], noNotes: { a: 3 } },
                            },
                        ],
                    },
                ],
            }),
            /plugins\.0\.games\.0\.features\.noNotes/,
        ],
        ['plugins that are no list', l => ({ ...l, plugins: 'x' }), /plugins/],
        [
            'a build with no id',
            l => ({
                ...l,
                plugins: [{ ...l.plugins[0], games: [{ gameId: 'g', builds: [{}] }] }],
            }),
            /builds/,
        ],
        [
            'a plugin with no version',
            l => ({ ...l, plugins: [{ id: 'snes', games: [] }] }),
            /plugins\.0/,
        ],
        [
            'a game with no id',
            l => ({ ...l, plugins: [{ ...l.plugins[0], games: [{}] }] }),
            /gameId/,
        ],
    ])(
        'SITE-60: %s stops with one line naming the release and the format',
        async (_w, make, why) => {
            const said = await newest({
                [LATEST]: out('2.5.0'),
                [gamesAt('v2.5.0')]: make(listOf('v2.5.0')),
            }).release.then(
                () => '',
                (e: Error) => e.message,
            );
            expect(said).toMatch(
                /^the games listed at v2\.5\.0 are not in the format this site reads: /,
            );
            expect(said).toMatch(why);
            expect(said).not.toMatch(/destructure/);
            expect(said).not.toContain('\n');
        },
    );

    it('SITE-60: an older list, its games with no features, is read: they bring none, and the build goes on', async () => {
        const { release } = newest({ [LATEST]: out('2.5.0'), [gamesAt('v2.5.0')]: v250() });
        const { support } = await release;
        const [plugin] = support.plugins;
        expect(plugin?.games.map((g: { gameId: string }) => g.gameId)).toEqual(['g']);
        expect(plugin?.games[0]).not.toHaveProperty('features');
        /* a plugin's newer release, with the game as it is now, asked of what that Mabel brings */
        const build = { id: 'b', label: 'L', verification: 'unit_only' };
        const game = {
            gameId: 'g',
            title: 'G',
            source: 'record' as const,
            path: 'x',
            builds: [build],
            features: { yes: ['map.outline'], partial: {}, no: [], na: [] },
        };
        const newer = { id: 'snes', repo: 'someone/snes', version: '1.1.0', games: [game] };
        expect(
            needsNext(
                { ...support, brings: support.plugins },
                { plugin: newer, game, builds: [build] },
            ),
        ).toBe('some');
    });

    it('SITE-60: a list that doesn’t fit stops before anything is written, the old site stays', async () => {
        const { fetch } = github({
            ...SDK,
            ...PROGRAMS,
            [LATEST]: out('2.5.0'),
            [gamesAt('v2.5.0')]: { ...listOf('v2.5.0'), plugins: 'x' },
        });
        const before = fs.readdirSync(root).sort();
        const asked: string[] = [];
        const said = await siteData({
            fetch,
            pins: [],
            gh: (args: string[]) => {
                asked.push(...args);
                return '';
            },
            root,
            kept,
        }).then(
            () => '',
            (e: Error) => e.message,
        );
        expect(said).toMatch(
            /^the games listed at v2\.5\.0 are not in the format this site reads: plugins$/,
        );
        /* nothing after the list was asked, and the build step writes its folder only after siteData answers */
        expect(asked).toEqual([]);
        expect(fs.readdirSync(root).sort()).toEqual(before);
    });

    it('SITE-61: the core’s Windows programs come from the release’s tag, in the format read', async () => {
        const at = (programs: unknown) =>
            newest({ [LATEST]: out('2.6.0'), [programsAt('v2.6.0')]: programs }).release;
        await expect(at(new Response('', { status: 404 }))).rejects.toThrow(
            /answered 404 for the Windows programs of 2\.6\.0/,
        );
        await expect(at([{ exe: 'x' }])).rejects.toThrow(
            /the Windows programs listed at v2\.6\.0 are not in the format this site reads/,
        );
    });

    it.each<[string, unknown]>([
        ['no list', {}],
        ['plugins that are no list', { plugins: 'x' }],
        ['a plugin with no manifest', { plugins: [{ id: 'x' }] }],
        ['a game with no builds list', { plugins: [{ manifest: { games: [{ builds: 1 }] } }] }],
        [
            'a build with no id',
            { plugins: [{ manifest: { games: [{ builds: [{ name: 'n' }] }] } }] },
        ],
        [
            'a build with no name',
            { plugins: [{ manifest: { games: [{ builds: [{ id: 'i' }] }] } }] },
        ],
    ])(
        'SITE-63: the plugins’ list at the tag with %s stops with one line naming the release',
        async (_what, file) => {
            const said = await newest({
                [LATEST]: out('2.6.0'),
                [manifestAt('v2.6.0')]: file,
            }).release.then(
                () => '',
                (error: Error) => error.message,
            );
            expect(said).toMatch(
                /^the plugins listed at v2\.6\.0 are not in the format this site reads: /,
            );
            expect(said).not.toContain('\n');
        },
    );

    it('SITE-63: the builds are the tag’s own, a game with none brings none, and a tag with no such file brings none and goes on', async () => {
        const some = { plugins: { a: { manifest: { games: [{ builds: [BUILD] }, {}] } } } };
        const { release } = newest({ [LATEST]: out('2.6.0'), [manifestAt('v2.6.0')]: some });
        expect((await release).manifestBuilds).toEqual([BUILD]);
        const lacking = newest({
            [LATEST]: out('2.6.0'),
            [manifestAt('v2.6.0')]: new Response('', { status: 404 }),
        });
        expect((await lacking.release).manifestBuilds).toEqual([]);
        /* only a 404 is a tag without the file: any other answer stops the build */
        const broken = newest({
            [LATEST]: out('2.6.0'),
            [manifestAt('v2.6.0')]: new Response('', { status: 500 }),
        });
        await expect(broken.release).rejects.toThrow(/500/);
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

describe('GitHub’s own program', () => {
    const failing = (error: object) =>
        runGh(['api', 'repos/x'], () => {
            throw Object.assign(new Error('failed'), error);
        });
    it('SITE-52: a file that isn’t there, or a huge one, is the release’s fault, and anything else is no answer', () => {
        for (const error of [{ stderr: 'gh: Not Found (HTTP 404)' }, { code: 'ENOBUFS' }])
            expect(() => failing(error)).toThrow(Misfit);
        for (const error of [
            { stderr: 'gh: API rate limit exceeded (HTTP 403)' },
            { stderr: 'gh: Server Error (HTTP 502)' },
            { code: 'ETIMEDOUT' },
            { code: 'ENOENT' },
        ]) {
            expect(() => failing(error)).toThrow(/gave no answer for repos\/x/);
            expect(() => failing(error)).not.toThrow(Misfit);
        }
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
