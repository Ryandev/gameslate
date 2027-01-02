import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginManifestSchema } from '../packages/sdk/src/plugin-package/manifest.js';
import { sampleFile } from '../packages/sdk/src/game-support/testing/sample-file.js';
import { look } from '../tools/site-follow.mjs';
import { siteGames } from '../tools/site/games.mjs';
import { NoAnswer, ask, oneLine } from '../tools/site/github.mjs';
import { RETRY_MS, madeFromOf } from '../tools/site/made-from.mjs';
import { pluginsOut } from '../tools/site/plugins-out.mjs';
import { siteData } from '../tools/site/released.mjs';
import { sohPages } from '../tools/site/soh.mjs';
import { MADE_FROM, SITE_URL } from '../tools/site/shell.mjs';
import { readSupport, type SupportData, type SupportPlugin } from '../tools/site/support.mjs';

/* The plugins the published site lists, each at its own newest release, and the hourly look for a newer one
 * (docs/specs/site.md, SITE-52 to SITE-56). Two made-up plugins, under ids the site knows a console of. */
const PINS = ['snes', 'ps1'].map(id => ({ id, repo: `someone/${id}`, version: '1.0.0' }));
const NOW = 2_000_000_000_000;
const MADE = `${SITE_URL}${MADE_FROM}?at=${NOW}`;
const MABEL = 'https://api.github.com/repos/mabelguide/mabelguide';
const latestOf = (id: string) => `https://api.github.com/repos/someone/${id}/releases/latest`;
const manifestAt = (id: string, v: string) =>
    `https://github.com/someone/${id}/releases/download/v${v}/manifest.json`;
const tagOf = (id: string, v: string) =>
    `https://api.github.com/repos/someone/${id}/releases/tags/v${v}`;
const status = (code: number) => new Response('', { status: code });

const outOf = (id: string, v: string, changes: object = {}) => ({
    tag_name: `v${v}`,
    draft: false,
    prerelease: false,
    assets: ['manifest.json', `${id}-${v}.zip`].map(name => ({ name, state: 'uploaded' })),
    ...changes,
});
const recordOf = (gameId: string, title = `The ${gameId}`) => ({ ...sampleFile(), gameId, title });
const manifestOf = (id: string, v: string, games = [`${id}-game`]) => ({
    id,
    name: id,
    version: v,
    sdkApi: 5,
    minSdk: '0.63.0',
    games: games.map(gameId => ({
        id: gameId,
        title: gameId,
        builds: sampleFile().builds.map((b, i) => ({
            id: b.id,
            name: `game-${i}`,
            kind: 'program',
        })),
    })),
    testedWith: ['1.0.0'],
    code: { file: 'live.js', sha256: 'a'.repeat(64) },
});
/* what the newest Mabel, 2.6.0, brings */
const brought = (id: string, gameId = `${id}-game`, title = `The ${gameId}`): SupportPlugin => ({
    id,
    repo: `someone/${id}`,
    version: '0.9.0',
    games: [
        {
            gameId,
            title,
            source: 'record',
            path: 'plugin/a/README.md',
            builds: sampleFile().builds,
            features: { yes: [], partial: {}, no: [], na: [] },
        },
    ],
});

/* GitHub and the live site, where both plugins have a 1.2.0 out and the site has 1.1.0 */
const FINE: Record<string, unknown> = {
    [`${MABEL}/releases/latest`]: outOf('x', '2.6.0', {
        assets: [{ name: 'Mabel-2.6.0-Setup.exe', state: 'uploaded' }],
    }),
    [`${MABEL}/contents/packages/sdk/package.json?ref=refs/tags/v2.6.0`]: { version: '0.60.0' },
    [`${MABEL}/contents/packages/daemon/src/attach/windows-programs.json?ref=refs/tags/v2.6.0`]: [
        { buildId: 'b-win' },
    ],
    [`${MABEL}/contents/packages/daemon/src/install/known-plugins.json?ref=refs/tags/v2.6.0`]: {
        plugins: [
            {
                manifest: {
                    games: [{ builds: [{ id: 'b-win', name: 'G.exe', kind: 'program' }] }],
                },
            },
        ],
    },
    [MADE]: { plugins: { snes: '1.1.0', ps1: '1.1.0' } },
    ...Object.fromEntries(
        PINS.flatMap(({ id }) => [
            [latestOf(id), outOf(id, '1.2.0')],
            [manifestAt(id, '1.2.0'), manifestOf(id, '1.2.0')],
            [manifestAt(id, '1.1.0'), manifestOf(id, '1.1.0')],
            [tagOf(id, '1.1.0'), outOf(id, '1.1.0')],
        ]),
    ),
};
function github(answers: Record<string, unknown>) {
    const sent: { url: string; headers: Record<string, string> }[] = [];
    const fetch = (url: string, { headers }: { headers: Record<string, string> }) => {
        sent.push({ url, headers });
        const answer = { ...FINE, ...answers }[url];
        if (answer instanceof Error) return Promise.reject(answer);
        if (answer instanceof Response) return Promise.resolve(answer.ok ? answer : answer.clone());
        if (answer === undefined) return Promise.reject(new Error(`asked for ${url}`));
        return Promise.resolve(Response.json(answer));
    };
    return { sent, fetch };
}
/* a repository's record files at a version, as `snes@1.2.0`: one game's each, or what is given */
type Records = Record<string, object[]>;
function ghOf(records: Records) {
    const asked: string[] = [];
    const gh = (args: string[]) => {
        asked.push(args[1]);
        const [, id, rest] = /^repos\/someone\/(\w+)\/(.*)$/.exec(args[1]) ?? [];
        const version = /v(\d+\.\d+\.\d+)/.exec(rest)?.[1];
        const files = records[`${id}@${version}`] ?? [recordOf(`${id}-game`)];
        if (rest.startsWith('git/trees/'))
            return files.map((_, i) => `plugin/g${i}/support.json`).join('\n');
        return JSON.stringify(files[Number(/g(\d+)\/support/.exec(rest)?.[1])]);
    };
    return { asked, gh };
}

/* a whole release, newest or not, of these games */
const releaseOf = (
    id: string,
    v: string,
    games: { gameId: string; title: string; builds?: { id: string }[] }[],
) => {
    const { builds } = sampleFile();
    return {
        answers: {
            [latestOf(id)]: outOf(id, v),
            [manifestAt(id, v)]: {
                ...manifestOf(id, v),
                games: games.map(g => ({
                    id: g.gameId,
                    title: g.title,
                    builds: (g.builds ?? builds).map((b, i) => ({
                        id: b.id,
                        name: `game-${i}`,
                        kind: 'program',
                    })),
                })),
            },
        },
        records: { [`${id}@${v}`]: games.map(g => ({ ...sampleFile(), ...g })) },
    };
};

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-site-plugins-'));
    fs.mkdirSync(path.join(root, 'release-notes'));
    fs.writeFileSync(path.join(root, 'release-notes/2.6.0.md'), '# T\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

interface World {
    answers?: Record<string, unknown>;
    records?: Records;
    brings?: SupportPlugin[];
    ids?: string[];
}
const pin = (id: string) => ({ id, repo: `someone/${id}`, version: '1.0.0' });
async function site({
    answers = {},
    records = {},
    brings = PINS.map(p => brought(p.id)),
    ids = PINS.map(p => p.id),
}: World) {
    const kept = path.join(root, 'support.json');
    fs.writeFileSync(kept, JSON.stringify({ release: 'v2.6.0', plugins: brings }));
    const { fetch, sent } = github(answers);
    const { gh, asked } = ghOf(records);
    const made = await siteData({
        fetch,
        token: 'T',
        pins: ids.map(pin),
        gh,
        root,
        kept,
        now: () => NOW,
    });
    return {
        ...made,
        sent,
        asked,
        has: Object.fromEntries(made.support.plugins.map(p => [p.id, p.version])),
        why: made.refusals.map(r => `${r.id}: ${r.why}`).join('\n'),
    };
}

describe('the plugins the site lists', () => {
    it('SITE-52: are each one’s newest release, whatever the lock pins, read at that release', async () => {
        expect(PluginManifestSchema.safeParse(manifestOf('snes', '1.2.0')).error).toBeUndefined();
        const { version, support, refusals, sent, asked } = await site({});
        expect(support.plugins.map(p => [p.id, p.version, p.minSdk])).toEqual([
            ['snes', '1.2.0', '0.63.0'],
            ['ps1', '1.2.0', '0.63.0'],
        ]);
        expect(support.plugins.map(p => p.games.map(g => g.gameId))).toEqual([
            ['snes-game'],
            ['ps1-game'],
        ]);
        expect(support.plugins[0].programs?.map(b => b.name)).toContain('game-0');
        expect([refusals, support.refused]).toEqual([[], {}]);
        /* SITE-63: the builds of the plugins the release shipped ride with the support data */
        expect(support.manifestBuilds).toEqual([{ id: 'b-win', name: 'G.exe', kind: 'program' }]);
        for (const at of asked) expect(at).toContain('v1.2.0');
        /* SITE-53: beside the Mabel that is out and what it brings, mixed with neither */
        expect([version, support.release, support.sdk]).toEqual(['2.6.0', 'v2.6.0', '0.60.0']);
        expect(support.brings?.map(p => p.version)).toEqual(['0.9.0', '0.9.0']);
        /* the token goes to GitHub's API alone */
        for (const { url, headers } of sent)
            expect('authorization' in headers, url).toBe(url.startsWith('https://api.github.com/'));
    });

    const newest = (changes: object) => ({ [latestOf('snes')]: outOf('snes', '1.2.0', changes) });
    const manifest = (answer: unknown) => ({ [manifestAt('snes', '1.2.0')]: answer });
    it.each<[string, Record<string, unknown>, RegExp, string]>([
        ['has no release', { [latestOf('snes')]: status(404) }, /answered 404/, ''],
        ['has only a draft', newest({ draft: true }), /1\.2\.0 is a draft/, '1.2.0'],
        ['has only a prerelease', newest({ prerelease: true }), /or a prerelease/, '1.2.0'],
        ['has a release with no files yet', newest({ assets: [] }), /no manifest\.json/, '1.2.0'],
        ['has a tag that is no version', newest({ tag_name: 'v1.2.0-rc.1' }), /no version/, ''],
        ['has lost its manifest', manifest(status(404)), /answered 404 for the manifest/, '1.2.0'],
        ['has an unreadable manifest', manifest(new Response('{')), /can't be read/, '1.2.0'],
        ['has a manifest that is none', manifest({ id: 'snes' }), /doesn't fit/, '1.2.0'],
        ['has another plugin’s', manifest(manifestOf('ps1', '1.2.0')), /another rel/, '1.2.0'],
        ['has another version’s', manifest(manifestOf('snes', '1.1.0')), /another rel/, '1.2.0'],
    ])(
        'SITE-52: one that %s stays as the live site has it, named, and the other goes on',
        async (_what, answers, why, version) => {
            const made = await site({ answers });
            expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
            expect(made.why).toMatch(why);
            expect(made.refusals).toMatchObject([{ id: 'snes', version, shown: '1.1.0' }]);
            expect(made.support.refused).toEqual({ snes: { version, at: NOW } });
            expect(made.asked.filter(a => a.includes('snes'))).toSatisfy((at: string[]) =>
                at.every(a => a.includes('v1.1.0')),
            );
        },
    );

    const [build] = sampleFile().builds;
    it.each<[string, object[], RegExp]>([
        ['can’t be read', [{ gameId: 'snes-game' }], /support\.json/],
        ['is of no game', [recordOf('snes-game'), recordOf('odd')], /record of odd, and no such/],
        ['is missing', [recordOf('odd')], /has no support record of snes-game/],
        ['is there twice', [recordOf('snes-game'), recordOf('snes-game')], /two support records/],
        [
            'names a build it doesn’t read',
            [{ ...recordOf('snes-game'), builds: [{ ...build, id: 'b'.repeat(40) }] }],
            /names a build it doesn't read/,
        ],
        ['has a name of no letters', [recordOf('snes-game', '???')], /gives its page no address/],
    ])('SITE-19, SITE-52: so does one whose game’s record %s', async (_what, files, why) => {
        const made = await site({ records: { 'snes@1.2.0': files } });
        expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
        expect(made.why).toMatch(why);
    });

    it('SITE-52: with none on the live site, or one that no longer fits, it is as the newest Mabel brings it, or left out', async () => {
        const answers = { [latestOf('snes')]: status(404) };
        const before = { ...answers, [MADE]: status(404) };
        expect((await site({ answers: before })).has).toEqual({ snes: '0.9.0', ps1: '1.2.0' });
        const both = await site({ answers: { ...answers, [manifestAt('snes', '1.1.0')]: {} } });
        expect(both.has).toEqual({ snes: '0.9.0', ps1: '1.2.0' });
        expect(both.why).toMatch(/answered 404.*manifest of 1\.1\.0 doesn't fit/);
        const none = await site({ answers: before, brings: [brought('ps1')] });
        expect(none.has).toEqual({ ps1: '1.2.0' });
        expect(none.refusals).toMatchObject([{ id: 'snes', shown: '' }]);
        /* the site's own file, broken: as none, or nothing could ever put it right */
        const broken = await site({ answers: { ...answers, [MADE]: new Response('<html>') } });
        expect(broken.has.snes).toBe('0.9.0');
    });

    it('SITE-52: a live version that was taken back or made a prerelease since isn’t shown again', async () => {
        const answers = { [latestOf('snes')]: status(404) };
        for (const since of [
            status(404),
            outOf('snes', '1.1.0', { prerelease: true }),
            outOf('snes', '1.0.9'),
        ]) {
            const made = await site({ answers: { ...answers, [tagOf('snes', '1.1.0')]: since } });
            expect(made.has).toEqual({ snes: '0.9.0', ps1: '1.2.0' });
            expect(made.refusals).toMatchObject([{ id: 'snes', shown: '0.9.0' }]);
        }
    });

    it('SITE-52: a game with no builds, which the schema allows, is that plugin’s fault alone', async () => {
        const [{ builds: _none, ...bare }] = manifestOf('snes', '1.2.0').games;
        const answer = { ...manifestOf('snes', '1.2.0'), games: [bare] };
        expect(PluginManifestSchema.safeParse(answer).success).toBe(true);
        const made = await site({ answers: { [manifestAt('snes', '1.2.0')]: answer } });
        expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
        expect(made.why).toMatch(/names a build it doesn't read/);
    });

    it('SITE-52: so is anything else that reading it throws, and only no answer stops them all', async () => {
        const reading = (thrown: unknown) => {
            const { gh } = ghOf({});
            return pluginsOut({
                fetch: github({}).fetch,
                pins: PINS,
                gh: args => {
                    if (args[1].includes('snes') && args[1].includes('v1.2.0')) throw thrown;
                    return gh(args);
                },
                mabel: { release: 'v2.6.0', sdk: '0.60.0', brings: [] },
                live: {
                    plugins: new Map([['snes', '1.1.0']]),
                    games: new Map(),
                    refused: new Map(),
                },
            });
        };
        const { plugins, refusals } = await reading(new TypeError('a slip of ours'));
        expect(plugins.map(p => p.version)).toEqual(['1.1.0', '1.2.0']);
        expect(refusals).toMatchObject([{ id: 'snes', why: 'a slip of ours' }]);
        await expect(reading(new NoAnswer('GitHub is out'))).rejects.toThrow('snes: GitHub is out');
    });

    it('SITE-16, SITE-52: with no Ship of Harkinian plugin listed the site has no page of it, and is still made', () => {
        const kept = readSupport({});
        expect(Object.keys(sohPages(kept))).toEqual(['shipofharkinian/index.html']);
        const without = kept.plugins.filter(p => p.id !== 'shipofharkinian');
        expect(sohPages({ ...kept, plugins: without })).toEqual({});
    });

    it('SITE-16, SITE-52: a Ship of Harkinian release without one of its two games is refused, for its own page needs both', async () => {
        const id = 'shipofharkinian';
        const made = await site({
            ids: [id, 'ps1'],
            brings: [],
            ...releaseOf(id, '1.2.0', [{ gameId: 'ship-of-harkinian', title: 'Ocarina' }]),
        });
        expect(made.has).toEqual({ ps1: '1.2.0' });
        expect(made.why).toBe(`${id}: the support data has no game 2ship2harkinian`);
    });

    it.each([
        ['a plugin’s release', latestOf('snes')],
        ['a plugin’s manifest', manifestAt('snes', '1.2.0')],
        ['the live site', MADE],
        ['Mabel’s release', `${MABEL}/releases/latest`],
    ])('SITE-52: no answer from GitHub for %s publishes nothing', async (_what, url) => {
        for (const answer of [new Error('ENOTFOUND'), status(503), status(403), status(429)])
            await expect(site({ answers: { [url]: answer } })).rejects.toThrow(
                /gave no answer|answered (?:503|403|429)/,
            );
    });

    it('SITE-52: Mabel’s own release that doesn’t fit publishes nothing', async () => {
        const answers = { [`${MABEL}/releases/latest`]: outOf('x', '2.6.0') };
        await expect(site({ answers })).rejects.toThrow(/has no Mabel-2\.6\.0-Setup\.exe/);
    });
});

describe('what a plugin’s release may take', () => {
    it('SITE-56: a release of more than 200 record files is refused before one is read', async () => {
        const many = (n: number) => Array.from({ length: n }, () => recordOf('snes-game'));
        const made = await site({ records: { 'snes@1.2.0': many(201) } });
        expect(made.has.snes).toBe('1.1.0');
        expect(made.why).toMatch(/201 files may be support records, over 200/);
        expect(made.asked.filter(a => /snes.*contents.*v1\.2\.0/.test(a))).toEqual([]);
        const fits = await site({ records: { 'snes@1.2.0': many(200) } });
        expect(fits.why).toMatch(/two support records/);
    });

    it('SITE-56: an endless answer is stopped after a few MB, and is that plugin’s fault alone', async () => {
        let sent = 0;
        let stopped = false;
        const endless = new ReadableStream({
            pull(c) {
                sent += 1_000_000;
                /* so that a reader with no limit fails, and not the machine */
                if (sent > 50_000_000) c.error(new Error('read on'));
                else c.enqueue(new Uint8Array(1_000_000).fill(32));
            },
            cancel() {
                stopped = true;
            },
        });
        const fetch = () => Promise.resolve(new Response(endless));
        await expect(ask({ fetch, what: 'it', url: 'x', accept: 'y' })).rejects.toThrow(
            /the answer for it is over 4 MB/,
        );
        expect(stopped).toBe(true);
        expect(sent).toBeLessThan(10_000_000);
        const big = Response.json({ filler: 'x'.repeat(4_000_001) });
        const made = await site({ answers: { [manifestAt('snes', '1.2.0')]: big } });
        expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
    });

    it('SITE-56: what a release says reaches the run’s log as one short line', () => {
        expect(oneLine(new Error('a\n::error::b\r\u001b[31mc'))).toBe('a ::error::b [31mc');
        expect(oneLine(new Error('x'.repeat(5000)))).toHaveLength(300);
    });
});

describe('two plugins that claim one game', () => {
    /* a release of `id` that also has `games`, by their ids and titles */
    const also = (id: string, games: [string, string?][], v = '1.2.0') => ({
        answers: {
            [manifestAt(id, v)]: manifestOf(id, v, [`${id}-game`, ...games.map(([g]) => g)]),
        },
        records: {
            [`${id}@${v}`]: [recordOf(`${id}-game`), ...games.map(([g, t]) => recordOf(g, t))],
        },
    });
    const merged = (...worlds: World[]): World => ({
        answers: Object.assign({}, ...worlds.map(w => w.answers)),
        records: Object.assign({}, ...worlds.map(w => w.records)),
    });

    it('SITE-52: the one that newly claims it is refused, wherever it stands in the lock, and both are named', async () => {
        for (const [taker, owner] of [
            ['snes', 'ps1'],
            ['ps1', 'snes'],
        ]) {
            const made = await site(also(taker, [[`${owner}-game`]]));
            expect(made.has).toEqual({ [taker]: '1.1.0', [owner]: '1.2.0' });
            expect(made.why).toBe(`${taker}: ${owner}-game is ${owner}'s`);
        }
    });

    it('SITE-52: a game the newest Mabel brings from a plugin stays that plugin’s, though its newest release has dropped it', async () => {
        const answers = {
            [manifestAt('ps1', '1.2.0')]: manifestOf('ps1', '1.2.0', ['other']),
        };
        const records = { 'ps1@1.2.0': [recordOf('other')] };
        const made = await site(merged({ answers, records }, also('snes', [['ps1-game']])));
        expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
    });

    it('SITE-52: of two new to Mabel, the one the live site has keeps it, and else the first in the lock', async () => {
        const two = merged(also('snes', [['fresh']]), also('ps1', [['fresh']]));
        expect((await site(two)).has).toEqual({ snes: '1.2.0', ps1: '1.1.0' });
        /* ps1's own newer release still has it: nobody can hold that back by naming the game too */
        for (const ps1 of ['1.1.0', '1.2.0']) {
            const made = { plugins: { snes: '1.1.0', ps1 }, games: { fresh: 'ps1' } };
            const kept = await site(merged(two, { answers: { [MADE]: made } }));
            expect(kept.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
            expect(kept.why).toBe("snes: fresh is ps1's");
        }
        /* a plugin that is no longer ours keeps nothing */
        const gone = { plugins: { snes: '1.1.0', ps1: '1.1.0' }, games: { fresh: 'old' } };
        expect((await site(merged(two, { answers: { [MADE]: gone } }))).has.snes).toBe('1.2.0');
    });

    it('SITE-52: the older release it falls back to is held to the same', async () => {
        const both = merged(also('snes', [['ps1-game']]), also('snes', [['ps1-game']], '1.1.0'));
        expect((await site(both)).has).toEqual({ snes: '0.9.0', ps1: '1.2.0' });
    });

    it('SITE-10, SITE-52: one name on two consoles gives both a page, and the newer one’s has its console’s name', async () => {
        /* snes stands first, and ps1's is the one the Mabel on offer has */
        const made = await site(also('snes', [['remake', 'The ps1-game']]));
        expect(made.why).toBe('');
        const { entries } = siteGames(made.support, { readsEmulators: false });
        expect(Object.fromEntries(entries.map(e => [e.gameId, e.slug]))).toEqual({
            'snes-game': 'the-snes-game',
            remake: 'the-ps1-game-super-nintendo',
            'ps1-game': 'the-ps1-game',
        });
    });

    const slugs = ({ support }: { support: SupportData }) =>
        siteGames(support, { readsEmulators: false }).entries.map(e => [e.plugin, e.slug]);

    it('SITE-10, SITE-52: an address Mabel brings stays its game’s, whoever takes the name and wherever it stands', async () => {
        /* both games are brought, and snes, first in the lock, now calls its own by ps1's name */
        const named = releaseOf('snes', '1.2.0', [{ gameId: 'snes-game', title: 'The ps1-game' }]);
        expect(slugs(await site(named))).toEqual([
            ['snes', 'the-ps1-game-super-nintendo'],
            ['ps1', 'the-ps1-game'],
        ]);
        /* and while ps1's own release has dropped the game */
        const without = releaseOf('ps1', '1.2.0', [{ gameId: 'ps1-other', title: 'Another' }]);
        expect(slugs(await site(merged(named, without)))).toEqual([
            ['snes', 'the-ps1-game-super-nintendo'],
            ['ps1', 'another'],
        ]);
    });

    it('SITE-10, SITE-52: Ship of Harkinian keeps its pages from a game of that name, and on its own console from one of its cartridge’s', async () => {
        const kept = readSupport({}).plugins;
        const soh = kept.filter(p => p.id === 'shipofharkinian');
        const games = soh[0].games.map(({ gameId, title, builds }) => ({ gameId, title, builds }));
        const cartridge = games.find(g => g.gameId === 'ship-of-harkinian')?.title ?? '';
        const world = (title: string) =>
            merged(
                releaseOf('shipofharkinian', '1.2.0', games),
                releaseOf('n64', '1.2.0', [{ gameId: 'n64-game', title }]),
            );
        const ids = ['n64', 'shipofharkinian'];
        const brings = [brought('n64'), ...soh];
        const port = await site({ ...world('Ship of Harkinian'), ids, brings });
        expect(port.why).toBe('');
        expect(slugs(port)).toContainEqual(['n64', 'ship-of-harkinian-nintendo-64']);
        expect(slugs(port)).toContainEqual(['shipofharkinian', 'ship-of-harkinian']);
        const same = await site({ ...world(cartridge), ids, brings });
        expect(same.has).toEqual({ n64: '0.9.0', shipofharkinian: '1.2.0' });
        expect(same.why).toMatch(/^n64: n64-game has the address of shipofharkinian's ship-of-/);
        /* though the live site has the taker's release already, and not yet the owner's newest */
        const live = { [MADE]: { plugins: { n64: '1.2.0', shipofharkinian: '1.1.0' } } };
        const later = await site({
            ...merged(world(cartridge), { answers: live }),
            ids,
            brings,
        });
        expect(later.has).toEqual({ n64: '0.9.0', shipofharkinian: '1.2.0' });
        /* and from the other game of its own plugin, listed before it */
        const [own] = soh;
        const renamed = own.games
            .map(g => (g.gameId === 'ship-of-harkinian' ? g : { ...g, title: 'Ship of Harkinian' }))
            .sort((x, y) => x.gameId.localeCompare(y.gameId));
        const support = {
            release: 'v2.6.0',
            sdk: '0.60.0',
            brings: soh,
            plugins: [{ ...own, games: renamed }],
        };
        const { entries } = siteGames(support, { readsEmulators: false });
        expect(entries.find(e => e.slug === 'ship-of-harkinian')?.system).toBe('PC');
    });

    it('SITE-52: one name twice on one console is refused here, before a page is made', async () => {
        const made = await site(also('snes', [['again', 'The snes-game']]));
        expect(made.has).toEqual({ snes: '1.1.0', ps1: '1.2.0' });
        expect(made.why).toMatch(/^snes: two games have the address games\/the-snes-game\//);
        /* and between two plugins: a name that is the other's address with its console */
        const taken = await site(
            merged(
                also('snes', [['long', 'The snes-game PlayStation']]),
                also('ps1', [['port', 'The snes-game']]),
            ),
        );
        expect(taken.why).toMatch(
            /^ps1: port has the address of snes's long, games\/the-snes-game-playst/,
        );
        expect(taken.has).toEqual({ snes: '1.2.0', ps1: '1.1.0' });
    });
});

describe('looking for a newer one', () => {
    const looks = (made: unknown, changes = {}) =>
        look({ fetch: github({ [MADE]: made, ...changes }).fetch, pins: PINS, now: () => NOW });
    const BOTH = { snes: '1.2.0', ps1: '1.2.0' };

    it('SITE-54: says nothing while the site has each newest version', async () => {
        expect(await looks({ plugins: BOTH })).toEqual({ behind: [], refused: [] });
    });

    it.each<[string, object, string]>([
        ['an older one', { ...BOTH, snes: '1.1.0' }, 'snes: 1.2.0 is out, and the site has 1.1.0'],
        [
            'one since taken back',
            { ...BOTH, ps1: '1.3.0' },
            'ps1: 1.2.0 is out, and the site has 1.3.0',
        ],
        ['none of a new plugin', { ps1: '1.2.0' }, 'snes: 1.2.0 is out, and the site has none'],
        [
            'one no longer ours',
            { ...BOTH, old: '1.0.0' },
            'the site has a plugin that is no longer ours',
        ],
        [
            'words for a version',
            { ...BOTH, snes: '\n::error::x' },
            'snes: 1.2.0 is out, and the site has none',
        ],
    ])('SITE-54: the site has %s: it is made again', async (_what, plugins, line) => {
        expect(await looks({ plugins })).toEqual({ behind: [line], refused: [] });
    });

    it('SITE-54: a site from before the file is made again, and no answer at all is a failed look', async () => {
        expect((await looks(status(404))).behind).toHaveLength(2);
        await expect(looks(status(503))).rejects.toThrow(/answered 503/);
        await expect(looks({}, { [latestOf('ps1')]: status(503) })).rejects.toThrow(
            /^ps1: GitHub answered 503/,
        );
    });

    it('SITE-54, SITE-55: a refused release is named, and tried again after a day or when a newer one is out', async () => {
        const made = (version: string, ageMs: number) => ({
            plugins: { ...BOTH, snes: '1.1.0' },
            refused: { snes: { version, at: NOW - ageMs } },
        });
        const named = ['snes 1.2.0'];
        expect(await looks(made('1.2.0', 0))).toEqual({ behind: [], refused: named });
        expect(await looks(made('1.2.0', RETRY_MS - 1))).toEqual({ behind: [], refused: named });
        expect(await looks(made('1.2.0', RETRY_MS))).toEqual({
            behind: ['snes: 1.2.0 is out, and was refused over a day ago'],
            refused: named,
        });
        expect(await looks(made('1.1.9', 0))).toEqual({
            behind: ['snes: 1.2.0 is out, and the site has 1.1.0'],
            refused: ['snes 1.1.9'],
        });
        /* the refused one was taken back, and the site has what is newest: it need only forget it */
        const back = { plugins: BOTH, refused: { snes: { version: '1.3.0', at: NOW } } };
        expect((await looks(back)).behind).toHaveLength(1);
    });

    it('SITE-54: a time that hasn’t come yet counts as none, or a refused release would never be tried again', async () => {
        const made = (at: number) => ({
            plugins: { ...BOTH, snes: '1.1.0' },
            refused: { snes: { version: '1.2.0', at } },
        });
        expect((await looks(made(NOW))).behind).toEqual([]);
        for (const at of [NOW + 1, NOW * 2])
            expect((await looks(made(at))).behind).toEqual([expect.stringMatching(/over a day/)]);
    });

    it('SITE-54: a plugin with no release to have doesn’t stop the look, and is tried once a day too', async () => {
        const gone = { [latestOf('snes')]: status(404) };
        const first = await looks({ plugins: { ...BOTH, snes: '1.1.0' } }, gone);
        expect(first.behind).toEqual([expect.stringMatching(/^snes: its newest release can't/)]);
        const refused = { snes: { version: '', at: NOW } };
        expect(await looks({ plugins: BOTH, refused }, gone)).toEqual({
            behind: [],
            refused: ['snes (no release to have)'],
        });
    });

    it('SITE-54: what a build refuses is what the next look reads, so it isn’t built every hour', async () => {
        const made = await site({ answers: { [manifestAt('snes', '1.2.0')]: {} } });
        const live = madeFromOf(made.support);
        expect(live).toEqual({
            mabel: 'v2.6.0',
            plugins: { snes: '1.1.0', ps1: '1.2.0' },
            games: { 'snes-game': 'snes', 'ps1-game': 'ps1' },
            refused: { snes: { version: '1.2.0', at: NOW } },
        });
        expect(await looks(live)).toEqual({ behind: [], refused: ['snes 1.2.0'] });
    });
});
