import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    POLL_MS,
    RELEASE_WAIT_MS,
    checkReleaseIds,
    mainCheckout,
    nextPatch,
    parseArgs,
    releasePlugins,
    withVersion,
} from '../tools/release-plugins.mjs';
import type { ReleaseDeps, RunResult } from '../tools/release-plugins.mjs';

/* a worktree of the core, apart from the folder its plugin repos sit in */
const CORE = '/home/user/wt/mabelguide';
const lock = {
    plugins: [
        {
            id: 'gamecube',
            repo: 'Owner/gameslate-gamecube',
            version: '0.8.18',
            url: 'u',
            sha256: 's',
        },
        { id: 'ps1', repo: 'Owner/gameslate-ps1', version: '0.4.2', url: 'u', sha256: 's' },
    ],
};
const TOOL = path.resolve(import.meta.dirname, '../tools/release-plugins.mjs');
const pkg = (v: string) => `{\n  "name": "x",\n  "version": "${v}",\n  "private": true\n}\n`;
const manifest = (v: string) => `{\n    "id": "x",\n    "version": "${v}",\n    "sdkApi": 5\n}\n`;

/* a pinned release's manifest as the core keeps it: its asset code's hash and the games it covers */
const pinnedCopy = (v: string, assetsSha: string) =>
    `${JSON.stringify({ version: v, assets: { sha256: assetsSha }, games: [{ id: 'one' }, { id: 'two' }] })}\n`;
/* the plugin repo's own manifest, which says its games and, once raised, each one's mapsSince */
const gamesManifest = (v: string, mapsSince: Record<string, string> = {}) =>
    `{\n    "id": "x",\n    "version": "${v}",\n    "minSdk": "0.44.0",\n    "games": [\n${[
        'one',
        'two',
    ]
        .map(
            g =>
                `        { "id": "${g}"${mapsSince[g] ? `, "mapsSince": "${mapsSince[g]}"` : ''} }`,
        )
        .join(',\n')}\n    ]\n}\n`;

interface Call {
    cmd: string;
    args: string[];
    cwd: string;
}

/** A fake world: the repos' files, and runs answered by `answer` (status 0, no output, unless it says otherwise). */
function world(answer: (call: Call) => Partial<RunResult> | undefined = () => undefined) {
    const files = new Map<string, string>([
        ['/home/user/src/gameslate-gamecube/package.json', pkg('0.8.18')],
        ['/home/user/src/gameslate-gamecube/plugin/manifest.json', manifest('0.8.18')],
        ['/home/user/src/gameslate-ps1/package.json', pkg('0.4.2')],
        ['/home/user/src/gameslate-ps1/plugin/manifest.json', manifest('0.4.2')],
        /* each release's notes, in its own repo before the run (RELPLUG-10) */
        [
            '/home/user/src/gameslate-gamecube/release-notes/0.8.19.md',
            '# The guide states amounts\n\n## One\n\n- It does.\n\nLessons: tests.md\n',
        ],
        [
            '/home/user/src/gameslate-ps1/release-notes/0.4.3.md',
            "# Tiers\n\nNothing you'll notice: a test.\n",
        ],
        /* the core's copies of the pinned releases' manifests, which pinning rewrites */
        [`${CORE}/tests/fixtures/plugin-manifests/gamecube.json`, pinnedCopy('0.8.18', 'a')],
        [`${CORE}/tests/fixtures/plugin-manifests/ps1.json`, pinnedCopy('0.4.2', 'a')],
        /* the lock and the index, which pinning rewrites and a stopped run puts back */
        [`${CORE}/plugins.lock.json`, '{ "before": true }\n'],
        [`${CORE}/packages/daemon/src/install/known-plugins.json`, '[]\n'],
    ]);
    const calls: Call[] = [];
    const logs: string[] = [];
    let clock = 0;
    const polls = new Map<string, number>();
    const deps: ReleaseDeps = {
        run(cmd, args, { cwd }) {
            const call = { cmd, args, cwd };
            calls.push(call);
            const given = answer(call);
            if (given) return { status: 0, stdout: '', stderr: '', ...given };
            if (cmd === 'gh' && args[0] === 'run') {
                /* the run shows in progress on the first poll, completed on the second */
                const slug = args[args.indexOf('--repo') + 1] ?? '';
                const n = (polls.get(slug) ?? 0) + 1;
                polls.set(slug, n);
                const tag = slug.endsWith('gamecube') ? 'v0.8.19' : 'v0.4.3';
                const status = n === 1 ? 'in_progress' : 'completed';
                const runs = [
                    { headBranch: 'v0.0.1', status: 'completed', conclusion: 'failure' },
                    { headBranch: tag, status, conclusion: n === 1 ? '' : 'success' },
                ];
                return { status: 0, stdout: JSON.stringify(runs), stderr: '' };
            }
            return { status: 0, stdout: '', stderr: '' };
        },
        exists: dir => [...files.keys()].some(f => f.startsWith(`${dir}/`)),
        readFile: f => {
            const text = files.get(f);
            if (text === undefined) throw new Error(`no ${f}`);
            return text;
        },
        writeFile: (f, text) => void files.set(f, text),
        removeFile: file => void files.delete(file),
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        log: line => void logs.push(line),
        coreDir: CORE,
        reposDir: '/home/user/src',
        lock,
    };
    return { deps, files, calls, logs };
}

const args = parseArgs([
    '--summary',
    'rewards apart',
    '--trailer',
    'Co-Authored-By: A <a@example.com>',
    'gamecube',
    'ps1',
]);
/* PCSYNC-11: the report on the repos about to be released, before the first release */
const syncReport =
    'mabelguide: node tools/plugin-claude-sync.mjs --repo /home/user/src/gameslate-gamecube --repo /home/user/src/gameslate-ps1';
const isNotesCheck = (c: Call) => c.args[0] === 'tools/release-page.mjs';
const line = (c: Call) => `${c.cwd.split('/').pop()}: ${c.cmd} ${c.args.join(' ')}`;

describe('release-plugins', () => {
    it('parses the releases, the summary and the trailers', () => {
        expect(args).toEqual({
            releases: [{ id: 'gamecube' }, { id: 'ps1' }],
            summary: 'rewards apart',
            trailers: ['Co-Authored-By: A <a@example.com>'],
            maps: [],
            remote: false,
        });
    });

    it("REMOTE-13: with --remote, runs the demo on the pins and the pin commit's check on the gaming PC", async () => {
        const w = world();
        await releasePlugins({ ...args, remote: true }, w.deps);
        const core = w.calls.map(line).filter(l => l.startsWith('mabelguide: yarn '));
        expect(core[1]).toBe('mabelguide: yarn ui:demo --remote');
        expect(core[2]).toMatch(/^mabelguide: yarn check-and-commit --remote -m chore\(plugins\)/);
        expect(parseArgs(['--remote', '--summary', 's', 'a']).remote).toBe(true);
    });

    it.each([
        /* RELPLUG-10: a note given here, as until 2026-12-30, says where notes go */
        [['--summary', 's', 'gamecube=tiers'], 'in its own repo, release-notes/<version>.md'],
        [['--summary', 's', 'gamecube 0.8.18'], '"gamecube 0.8.18" is not'],
        [['--summary', 's', 'a', 'a'], '"a" is named twice'],
        [['--summary', 's'], 'name at least one plugin'],
        [['a'], '--summary is required'],
        [['a', '--summary'], '--summary needs a value'],
    ])('refuses %j', (argv, message) => {
        expect(() => parseArgs(argv)).toThrow(message);
    });

    it('RELPLUG-02: refuses a summary that repeats the pin subject, saying what it is for', () => {
        for (const summary of ['pin n64 0.159.23', 'chore(plugins): pin n64', 'Pin n64 x']) {
            expect(() => parseArgs(['--summary', summary, 'a'])).toThrow(
                /repeats the pin commit's subject.*only the note in the brackets/s,
            );
        }
        expect(parseArgs(['--summary', 'pinned maps apart', 'a']).summary).toBe(
            'pinned maps apart',
        );
    });

    it("RELPLUG-01: refuses an id the lock doesn't hold, naming the lock's own", () => {
        const named = (id: string) => ({
            releases: [{ id }],
            summary: 's',
            trailers: [],
        });
        expect(() => checkReleaseIds(named('gamecube'), lock)).not.toThrow();
        expect(() => checkReleaseIds(named('gamecube'), { plugins: [] })).toThrow(/no plugin/);
        expect(() => checkReleaseIds(named('nosuch'), lock)).toThrow(
            /plugins.lock.json has no plugin "nosuch".*known ids: gamecube, ps1/,
        );
    });

    describe('with another check holding the machine', () => {
        /* a live marker (this test's own pid) that started first: a tool that waited would sit */
        const runTool = (...toolArgs: string[]) => {
            const quietDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-args-quiet-'));
            try {
                fs.chmodSync(quietDir, 0o700);
                fs.writeFileSync(
                    path.join(quietDir, `${process.pid}.json`),
                    JSON.stringify({
                        pid: process.pid,
                        procStart: null,
                        startedAt: 0,
                        command: 'a full check',
                        cwd: '/home/user/x',
                    }),
                );
                const env: NodeJS.ProcessEnv = { ...process.env, MABEL_QUIET_DIR: quietDir };
                delete env.MABEL_QUIET_HOLDER;
                delete env.MABEL_RELEASE_ARGS_CHECKED;
                return spawnSync(process.execPath, [TOOL, ...toolArgs], {
                    env,
                    encoding: 'utf8',
                    timeout: 20_000,
                });
            } finally {
                fs.rmSync(quietDir, { recursive: true, force: true });
            }
        };

        it('RELPLUG-01: a bad id fails at once, with no wait', () => {
            const r = runTool('--summary', 'a note', 'nosuchgame');
            expect(r.signal).toBeNull();
            expect(r.status).toBe(1);
            expect(r.stderr).toContain('plugins.lock.json has no plugin "nosuchgame"');
            expect(r.stdout + r.stderr).not.toContain('waiting');
        }, 30_000);

        it('RELPLUG-02: a summary repeating the pin subject fails at once, with no wait', () => {
            const r = runTool('--summary', 'pin n64 0.1.2', 'n64');
            expect(r.signal).toBeNull();
            expect(r.status).toBe(1);
            expect(r.stderr).toContain("repeats the pin commit's subject");
        }, 30_000);
    });

    describe('what a release says of its maps (#708)', () => {
        const GC = '/home/user/src/gameslate-gamecube/plugin/manifest.json';
        const copy = `${CORE}/tests/fixtures/plugin-manifests/gamecube.json`;
        const only = (...extra: string[]) => parseArgs(['--summary', 'maps', ...extra, 'gamecube']);
        /* a release of gamecube whose pin writes a copy with `assetsSha` */
        const releaseWith = (assetsSha: string, extra: string[], mapsSince = {}) => {
            const w: ReturnType<typeof world> = world(c => {
                if (c.args[0] === 'tools/pin-plugin.mjs')
                    w.files.set(copy, pinnedCopy('0.8.19', assetsSha));
                return undefined;
            });
            w.files.set(GC, gamesManifest('0.8.18', mapsSince));
            const run = () => releasePlugins(only(...extra), w.deps);
            return { w, run };
        };
        const committedPins = (w: ReturnType<typeof world>) =>
            w.calls.some(c => c.args.includes('check-and-commit') && c.cwd === CORE);

        it('RELPLUG-03: reads --maps <id>/<game>=changed|same, and refuses the rest at once', () => {
            expect(
                only('--maps', 'gamecube/one=changed', '--maps', 'gamecube/two=same').maps,
            ).toEqual([
                { id: 'gamecube', game: 'one', changed: true },
                { id: 'gamecube', game: 'two', changed: false },
            ]);
            expect(parseArgs(['--summary', 's', 'ps1']).maps).toEqual([]);
            for (const bad of [
                'gamecube=changed',
                'gamecube/one=maybe',
                'gamecube/one',
                'x/y/z=same',
            ])
                expect(() => only('--maps', bad)).toThrow(/is not <id>\/<game>=changed\|same/);
            expect(() => only('--maps')).toThrow(/is not <id>\/<game>=changed\|same/);
            expect(() => only('--maps', 'ps1/one=same')).toThrow(/"ps1", which is not released/);
            expect(() =>
                only('--maps', 'gamecube/one=same', '--maps', 'gamecube/one=changed'),
            ).toThrow(/twice/);
        });

        it("RELPLUG-05: changed sets the game's mapsSince to the new version, the other game's untouched", async () => {
            const { w, run } = releaseWith(
                'b',
                ['--maps', 'gamecube/one=changed', '--maps', 'gamecube/two=same'],
                { two: '0.8.10' },
            );
            await run();
            const text = w.files.get(GC) ?? '';
            expect(JSON.parse(text)).toEqual(
                JSON.parse(gamesManifest('0.8.19', { one: '0.8.19', two: '0.8.10' })),
            );
            /* RELPLUG-07: the release's diff is the version line and the one mapsSince line */
            const was = gamesManifest('0.8.18', { two: '0.8.10' }).split('\n');
            const now = text.split('\n');
            expect(now.filter(l => !was.includes(l))).toEqual([
                '    "version": "0.8.19",',
                '        { "id": "one", "mapsSince": "0.8.19" },',
            ]);
            /* its indent and final newline are kept */
            expect(text.startsWith('{\n    "id": "x"')).toBe(true);
            expect(text.endsWith('}\n')).toBe(true);
        });

        it('RELPLUG-05: same is refused for a game whose maps have no version to keep, before anything is committed', async () => {
            const { w, run } = releaseWith('a', ['--maps', 'gamecube/one=same']);
            await expect(run()).rejects.toThrow(/one has no mapsSince/);
            expect(w.calls.some(c => c.args.includes('tag'))).toBe(false);
        });

        it('RELPLUG-04: changed asset code with a game left unsaid is not committed, naming the game', async () => {
            const { w, run } = releaseWith('b', ['--maps', 'gamecube/one=same'], { one: '0.8.1' });
            await expect(run()).rejects.toThrow(
                /asset code changed since 0\.8\.18.*maps of two.*--maps gamecube\/two=changed\|same/,
            );
            expect(committedPins(w)).toBe(false);
            expect(w.logs.join('\n')).toMatch(/put back/);
        });

        it('RELPLUG-04: changed asset code with none of the games said is refused too', async () => {
            const { w, run } = releaseWith('b', []);
            await expect(run()).rejects.toThrow(/maps of one, two/);
            expect(committedPins(w)).toBe(false);
        });

        it('RELPLUG-04: changed asset code with every game said goes on to the pin commit', async () => {
            const { w, run } = releaseWith(
                'b',
                ['--maps', 'gamecube/one=changed', '--maps', 'gamecube/two=same'],
                {
                    two: '0.8.1',
                },
            );
            await run();
            expect(committedPins(w)).toBe(true);
        });

        it('RELPLUG-06: a wrong flag for any plugin stops the run before anything is released', async () => {
            const w: ReturnType<typeof world> = world();
            w.files.set(GC, gamesManifest('0.8.18'));
            const bad = parseArgs([
                '--summary',
                'maps',
                '--maps',
                'ps1/one=changed',
                'gamecube',
                'ps1',
            ]);
            w.files.set(
                '/home/user/src/gameslate-ps1/plugin/manifest.json',
                gamesManifest('0.4.2').replace('    "minSdk": "0.44.0",\n', ''),
            );
            await expect(releasePlugins(bad, w.deps)).rejects.toThrow(/raise minSdk to 0\.44\.0/);
            /* gamecube comes first and is fine, yet nothing of it was pulled, committed or tagged */
            expect(w.calls.some(c => c.args.includes('pull') || c.args.includes('tag'))).toBe(
                false,
            );
        });

        it('RELPLUG-06: an unknown game is refused before anything is released', async () => {
            const { w, run } = releaseWith('b', ['--maps', 'gamecube/nine=changed']);
            await expect(run()).rejects.toThrow(/lists no game "nine"/);
            expect(w.calls.some(c => c.args.includes('pull'))).toBe(false);
        });

        it('RELPLUG-07: a wrong declaration puts every pin file back, and says what stays released and what to do', async () => {
            const { w, run } = releaseWith('b', ['--maps', 'gamecube/one=same'], { one: '0.8.1' });
            const lock = '{ "before": true }\n';
            const err = await run().catch((e: unknown) => (e instanceof Error ? e.message : ''));
            expect(w.files.get(`${CORE}/plugins.lock.json`)).toBe(lock);
            expect(w.files.get(copy)).toBe(pinnedCopy('0.8.18', 'a'));
            expect(err).toContain('gamecube 0.8.19 stays released and is not pinned');
            expect(err).toContain('plugins.lock.json');
            expect(err).toContain('tests/fixtures/plugin-manifests/gamecube.json');
            expect(err).toContain('Release gamecube again with the flags above');
        });

        it('RELPLUG-07: a needless "changed" tells what to put back in the repo before releasing again', async () => {
            const { w, run } = releaseWith('a', ['--maps', 'gamecube/one=changed']);
            const err = await run().catch((e: unknown) => (e instanceof Error ? e.message : ''));
            expect(err).toContain('gamecube 0.8.19 stays released and is not pinned');
            expect(err).toContain('sets mapsSince 0.8.19 for one');
            expect(err).toContain('one (remove it)');
            expect(err).toContain(
                'then release gamecube again without --maps gamecube/one=changed',
            );
            expect(w.files.get(copy)).toBe(pinnedCopy('0.8.18', 'a'));
        });

        it('RELPLUG-04: the same asset code asks nothing, and a "changed" over it is refused', async () => {
            const quiet = releaseWith('a', []);
            await quiet.run();
            expect(committedPins(quiet.w)).toBe(true);
            const wrong = releaseWith('a', ['--maps', 'gamecube/one=changed']);
            await expect(wrong.run()).rejects.toThrow(/asset code is the same as 0\.8\.18's.*one/);
            expect(committedPins(wrong.w)).toBe(false);
        });
    });

    it('bumps the patch version, keeping the file as written', () => {
        expect(nextPatch('0.8.18')).toBe('0.8.19');
        expect(nextPatch('1.9.9')).toBe('1.9.10');
        expect(() => nextPatch('v1.0.0')).toThrow(/not a X.Y.Z/);
        expect(withVersion(pkg('0.8.18'), '0.8.18', '0.8.19', 'p')).toBe(pkg('0.8.19'));
        expect(() => withVersion(pkg('0.8.18'), '0.8.17', '0.8.18', 'p')).toThrow(
            /p has 0 "version": "0.8.17" lines/,
        );
        expect(() =>
            withVersion(`${pkg('1.0.0')}"version": "1.0.0"`, '1.0.0', '1.0.1', 'p'),
        ).toThrow(/has 2/);
    });

    it('releases each repo in order, waits for its run, then pins them all and commits the pins', async () => {
        const w = world();
        const released = await releasePlugins(args, w.deps);
        expect(released).toEqual([
            { id: 'gamecube', version: '0.8.19', raised: [] },
            { id: 'ps1', version: '0.4.3', raised: [] },
        ]);
        const auth = '-c credential.helper= -c credential.helper=!gh auth git-credential';
        const message = (s: string) => `${s}\n\nCo-Authored-By: A <a@example.com>`;
        const pull = (id: string) => `gameslate-${id}: git ${auth} pull -q --ff-only`;
        const check = (id: string, v: string) =>
            `mabelguide: node tools/release-page.mjs check ${v} --repo /home/user/src/gameslate-${id}`;
        const listed = (id: string) =>
            `mabelguide: node tools/release-page.mjs check-listed-tags --repo /home/user/src/gameslate-${id} --git-config credential.helper= --git-config credential.helper=!gh auth git-credential`;
        const status = (id: string) =>
            `gameslate-${id}: git status --porcelain -- package.json plugin/manifest.json release-notes/never-released.json`;
        const release = (id: string, v: string, note: string) => [
            pull(id),
            status(id),
            `gameslate-${id}: yarn install`,
            check(id, v),
            `gameslate-${id}: yarn run check-and-commit -m ${message(`chore(release): ${v}: ${note}`)} package.json plugin/manifest.json release-notes/${v}.md`,
            `gameslate-${id}: git tag v${v}`,
            `gameslate-${id}: git ${auth} push -q origin main v${v}`,
        ];
        const gh = (id: string) =>
            `gameslate-${id}: gh run list --repo Owner/gameslate-${id} --workflow release.yml --limit 10 --json headBranch,status,conclusion`;
        const site =
            'mabelguide: gh workflow run site-follow.yml --repo mabelguide/mabelguide --ref main';
        const pinStatus =
            'mabelguide: git status --porcelain --untracked-files=all -- plugins.lock.json tests/fixtures/plugin-manifests packages/daemon/src/install/known-plugins.json';
        expect(w.calls.map(line)).toEqual([
            pinStatus,
            syncReport,
            /* RELPLUG-10: every release's notes are checked before the first release */
            pull('gamecube'),
            status('gamecube'),
            listed('gamecube'),
            check('gamecube', '0.8.19'),
            pull('ps1'),
            status('ps1'),
            listed('ps1'),
            check('ps1', '0.4.3'),
            ...release('gamecube', '0.8.19', 'The guide states amounts\n\nLessons: tests.md'),
            gh('gamecube'),
            gh('gamecube'),
            ...release('ps1', '0.4.3', 'Tiers'),
            gh('ps1'),
            gh('ps1'),
            site,
            pinStatus,
            'mabelguide: node tools/pin-plugin.mjs gamecube@0.8.19 ps1@0.4.3',
            'mabelguide: yarn build',
            'mabelguide: yarn ui:demo',
            'mabelguide: node tools/demo-stamp.mjs check-lock',
            `mabelguide: yarn check-and-commit -m ${message('chore(plugins): pin gamecube 0.8.19, ps1 0.4.3 (rewards apart)')} plugins.lock.json packages/daemon/src/install/known-plugins.json tests/fixtures/plugin-manifests/gamecube.json tests/fixtures/plugin-manifests/ps1.json`,
        ]);
        expect(w.files.get('/home/user/src/gameslate-gamecube/package.json')).toBe(pkg('0.8.19'));
        expect(w.files.get('/home/user/src/gameslate-gamecube/plugin/manifest.json')).toBe(
            manifest('0.8.19'),
        );
        expect(w.files.get('/home/user/src/gameslate-ps1/plugin/manifest.json')).toBe(
            manifest('0.4.3'),
        );
    });

    describe('the website, once the releases are out', () => {
        const asksSite = (c: Call) => c.cmd === 'gh' && c.args[0] === 'workflow';

        it('RELPLUG-12: a look it can’t start is said, with the command to type, and stops nothing', async () => {
            const w = world(c => (asksSite(c) ? { status: 1, stderr: 'HTTP 403' } : undefined));
            await releasePlugins(args, w.deps);
            expect(w.logs.join('\n')).toMatch(
                /wasn't asked .*\(exit 1\).*By hand: gh workflow run site-follow\.yml --repo \S+ --ref main/,
            );
            expect(w.logs.at(-1)).toMatch(/^pinned and committed/);
        });

        it('RELPLUG-12: is asked to look for what came out before a failure, and for nothing when none did', async () => {
            const failing = (tag: string) =>
                world(c =>
                    c.cmd === 'git' && c.args.includes('push') && c.args.includes(tag)
                        ? { status: 1 }
                        : undefined,
                );
            const second = failing('v0.4.3');
            await expect(releasePlugins(args, second.deps)).rejects.toThrow(/ps1: git push/);
            expect(second.calls.filter(asksSite)).toHaveLength(1);
            const first = failing('v0.8.19');
            await expect(releasePlugins(args, first.deps)).rejects.toThrow(/gamecube: git push/);
            expect(first.calls.filter(asksSite)).toEqual([]);
        });
    });

    /* one repo at a time moves from gameslate-<id> to mabelguide-<id>, its folder sometime later
     * or sooner */
    describe('a repo and its folder under different names', () => {
        const moved = {
            plugins: lock.plugins.map(p =>
                p.id === 'gamecube' ? { ...p, repo: 'mabelguide/mabelguide-gamecube' } : p,
            ),
        };
        const one = parseArgs(['--summary', 'a note', 'gamecube']);
        const origin = (url: string) => (c: Call) => {
            if (c.cmd === 'git' && c.args.join(' ') === 'remote get-url origin')
                return { stdout: `${url}\n` };
            /* the moved repo's release run is found under its new name */
            if (c.cmd === 'gh')
                return {
                    stdout: '[{"headBranch":"v0.8.19","status":"completed","conclusion":"success"}]',
                };
            return undefined;
        };
        const renamed = (w: ReturnType<typeof world>) => {
            for (const [file, text] of [...w.files]) {
                if (!file.includes('/gameslate-gamecube/')) continue;
                w.files.delete(file);
                w.files.set(file.replace('/gameslate-gamecube/', '/mabelguide-gamecube/'), text);
            }
        };

        it.each([
            'git@github.com:mabelguide/mabelguide-gamecube.git',
            'https://github.com/mabelguide/mabelguide-gamecube',
            /* not yet pointed at the new address, which GitHub redirects */
            'https://github.com/Owner/gameslate-gamecube.git',
        ])('RELPLUG-08: releases from the folder of the old name, origin %s', async url => {
            const w = world(origin(url));
            const released = await releasePlugins(one, { ...w.deps, lock: moved });
            expect(released.map(p => p.version)).toEqual(['0.8.19']);
            expect(w.files.get('/home/user/src/gameslate-gamecube/package.json')).toBe(
                pkg('0.8.19'),
            );
            const pushes = w.calls.filter(c => c.args.includes('push'));
            expect(pushes.map(c => c.cwd)).toEqual(['/home/user/src/gameslate-gamecube']);
            expect(w.calls.find(c => c.cmd === 'gh')?.args).toContain(
                'mabelguide/mabelguide-gamecube',
            );
        });

        it('RELPLUG-08: releases from the folder of the new name while the lock has the old', async () => {
            const w = world(origin('git@github.com:mabelguide/mabelguide-gamecube.git'));
            renamed(w);
            await releasePlugins(one, w.deps);
            expect(w.files.get('/home/user/src/mabelguide-gamecube/package.json')).toBe(
                pkg('0.8.19'),
            );
        });

        it.each([
            'git@github.com:Owner/gameslate-ps1.git',
            'git@github.com:mabelguide/mabelguide-gamecube-tools.git',
            'git@github.com:Owner/gamecube.git',
        ])("RELPLUG-08: refuses that folder when its origin is another's, %s", async url => {
            const w = world(origin(url));
            await expect(releasePlugins(one, { ...w.deps, lock: moved })).rejects.toThrow(
                /gameslate-gamecube.*origin.*not mabelguide\/mabelguide-gamecube/,
            );
            expect(w.calls.map(c => c.args.join(' '))).toEqual(['remote get-url origin']);
        });

        it("RELPLUG-08: a folder of the repo's own name is used first, its origin unasked", async () => {
            const w = world();
            w.files.set('/home/user/src/mabelguide-gamecube/package.json', pkg('0.8.18'));
            await releasePlugins(one, w.deps);
            expect(w.files.get('/home/user/src/gameslate-gamecube/package.json')).toBe(
                pkg('0.8.19'),
            );
            expect(w.calls.some(c => c.args.includes('get-url'))).toBe(false);
        });

        it('RELPLUG-08: refuses, before releasing any, a plugin with no folder of either name', async () => {
            const w = world();
            for (const file of [...w.files.keys()])
                if (file.includes('/gameslate-ps1/')) w.files.delete(file);
            w.files.set('/home/user/src/gameslate-ps1-wt/package.json', pkg('0.4.2'));
            await expect(releasePlugins(args, w.deps)).rejects.toThrow(
                'ps1: no folder gameslate-ps1 or mabelguide-ps1 in /home/user/src',
            );
            expect(w.calls).toEqual([]);
        });
    });

    it("RELPLUG-10: notes that don't fit stop the run with nothing released, saying why", async () => {
        const w = world(c =>
            c.args[0] === 'tools/release-page.mjs' && c.args.includes('0.4.3')
                ? { status: 1, stderr: 'release-page: 0.4.3 has no notes' }
                : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /ps1: the notes for 0\.4\.3 failed.*0\.4\.3 has no notes/s,
        );
        /* gamecube comes first and its notes are fine */
        expect(w.calls.some(c => c.args.includes('check-and-commit'))).toBe(false);
        expect(w.calls.some(c => c.args.includes('push'))).toBe(false);
    });

    it('RELPLUG-10: prints what the check says, and a refusal names never-released.json', async () => {
        const said =
            'the notes for 0.8.19 fit what changed since v0.8.18\nnot on the page: a: a rename\n';
        const w = world(c =>
            c.args[0] === 'tools/release-page.mjs' && c.args.includes('0.8.19')
                ? { stdout: said }
                : undefined,
        );
        await releasePlugins(args, w.deps);
        expect(w.logs).toContain('gamecube: the notes for 0.8.19 fit what changed since v0.8.18');
        expect(w.logs).toContain('gamecube: not on the page: a: a rename');
        const stopped = world(c =>
            c.args[0] === 'tools/release-page.mjs' && c.args.includes('0.4.3')
                ? { status: 1, stderr: 'release-page: 0.4.3 has no notes' }
                : undefined,
        );
        await expect(releasePlugins(args, stopped.deps)).rejects.toThrow(
            /ps1: the notes for 0\.4\.3 failed[\s\S]*release-notes\/never-released\.json/,
        );
    });

    it('RELPLUG-10: a tag the never-released list names that origin lost stops the run before any release', async () => {
        const w = world(c =>
            c.args[1] === 'check-listed-tags' && c.args.includes('/home/user/src/gameslate-ps1')
                ? { status: 1, stderr: 'release-page: names v0.4.1, which is no longer on origin' }
                : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /ps1: the tags in .*no longer on origin/s,
        );
        expect(w.calls.some(c => c.args.includes('check-and-commit'))).toBe(false);
        expect(w.calls.some(c => c.args.includes('push'))).toBe(false);
    });

    it('RELPLUG-10: the listed-tags check reaches origin with the login the pull and push use', async () => {
        const w = world();
        await releasePlugins(args, w.deps);
        const listed = w.calls.filter(c => c.args[1] === 'check-listed-tags');
        expect(listed).toHaveLength(2);
        for (const call of listed) {
            const at = call.args.indexOf('--git-config');
            expect(call.args.slice(at)).toEqual([
                '--git-config',
                'credential.helper=',
                '--git-config',
                'credential.helper=!gh auth git-credential',
            ]);
        }
    });

    it('RELPLUG-10: tells the check which maps this release says changed', async () => {
        const w = world();
        w.files.set(
            '/home/user/src/gameslate-gamecube/plugin/manifest.json',
            gamesManifest('0.8.18', { two: '0.8.1' }),
        );
        const maps = ['--maps', 'gamecube/one=changed', '--maps', 'gamecube/two=same'];
        /* the pin copy is unchanged here, so the run stops after the release */
        await releasePlugins(parseArgs(['--summary', 's', ...maps, 'gamecube']), w.deps).catch(
            () => undefined,
        );
        const checks = w.calls.filter(
            c => c.args[0] === 'tools/release-page.mjs' && c.args[1] === 'check',
        );
        expect(checks).toHaveLength(2);
        for (const c of checks) expect(c.args.slice(5)).toEqual(['--maps-changed', 'one']);
    });

    it('stops at a failed release commit: no tag, no push, nothing pinned', async () => {
        const w = world(c =>
            c.args.includes('check-and-commit') && c.cwd.endsWith('ps1')
                ? { status: 1, stdout: 'Tests  1 failed' }
                : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /ps1: the release commit failed \(exit 1\): Tests {2}1 failed/,
        );
        const after = w.calls.slice(
            w.calls.findIndex(c => c.args.includes('check-and-commit') && c.cwd.endsWith('ps1')),
        );
        expect(after.some(c => c.args.includes('tag') || c.args.includes('push'))).toBe(false);
        expect(w.calls.filter(c => c.cwd === CORE && !isNotesCheck(c)).map(line)).toEqual([
            'mabelguide: git status --porcelain --untracked-files=all -- plugins.lock.json tests/fixtures/plugin-manifests packages/daemon/src/install/known-plugins.json',
            syncReport,
            /* RELPLUG-12: gamecube is out */
            'mabelguide: gh workflow run site-follow.yml --repo mabelguide/mabelguide --ref main',
        ]);
        expect(w.logs).toContain(
            'released before the failure, not pinned: node tools/pin-plugin.mjs gamecube@0.8.19',
        );
    });

    /* 2026-12-17: shipofharkinian 0.8.7 renamed a Quest heading a core check read, and the pins
     * went in with yarn ui:demo failing on them (fixed in 75918c9) */
    it('commits no pins the demo fails on, and says how to commit them once it passes', async () => {
        const w = world(c =>
            c.args[0] === 'ui:demo' ? { status: 1, stdout: 'UI demo check FAILED' } : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /yarn ui:demo on the pins failed \(exit 1\): UI demo check FAILED/,
        );
        expect(w.calls.some(c => c.args.includes('check-and-commit') && c.cwd === CORE)).toBe(
            false,
        );
        expect(w.logs).toContain(
            'pinned, not committed: once yarn build && yarn ui:demo pass, yarn check-and-commit -m "<message>" plugins.lock.json packages/daemon/src/install/known-plugins.json tests/fixtures/plugin-manifests/gamecube.json tests/fixtures/plugin-manifests/ps1.json',
        );
    });

    it.each([
        ['the build', (c: Call) => c.args[0] === 'build'],
        ['a demo that passed on other builds', (c: Call) => c.args.includes('check-lock')],
    ])('commits no pins when %s fails', async (_what, failing) => {
        const w = world(c => (failing(c) ? { status: 1 } : undefined));
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(/failed \(exit 1\)/);
        expect(w.calls.some(c => c.args.includes('check-and-commit') && c.cwd === CORE)).toBe(
            false,
        );
        expect(w.logs.some(l => l.startsWith('pinned, not committed'))).toBe(true);
    });

    it('stops when the release run fails, and pins nothing', async () => {
        const w = world(c =>
            c.cmd === 'gh'
                ? {
                      stdout: JSON.stringify([
                          { headBranch: 'v0.8.19', status: 'completed', conclusion: 'failure' },
                      ]),
                  }
                : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /gamecube 0.8.19: the release run ended failure[\s\S]*release-notes\/never-released\.json/,
        );
        expect(w.calls.filter(c => c.cwd === CORE && !isNotesCheck(c)).map(line)).toEqual([
            'mabelguide: git status --porcelain --untracked-files=all -- plugins.lock.json tests/fixtures/plugin-manifests packages/daemon/src/install/known-plugins.json',
            syncReport,
        ]);
    });

    it('gives up on a release run that never completes, at the deadline', async () => {
        const w = world(c => (c.cmd === 'gh' ? { stdout: '[]' } : undefined));
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(
            /no completed release run after 30 min/,
        );
        const polls = w.calls.filter(c => c.cmd === 'gh').length;
        expect(polls).toBe(RELEASE_WAIT_MS / POLL_MS + 1);
    });

    it('refuses a repo whose versioned files have changes, or whose versions disagree', async () => {
        const dirty = world(c =>
            c.args.includes('status') && c.cwd !== CORE
                ? { stdout: ' M plugin/manifest.json\n' }
                : undefined,
        );
        await expect(releasePlugins(args, dirty.deps)).rejects.toThrow(/uncommitted changes/);
        expect(dirty.calls.some(c => c.args.includes('install'))).toBe(false);
        /* before its notes are held to a HEAD without those changes (RELPLUG-10) */
        expect(dirty.calls.some(isNotesCheck)).toBe(false);

        const split = world();
        split.files.set(
            '/home/user/src/gameslate-gamecube/plugin/manifest.json',
            manifest('0.8.17'),
        );
        await expect(releasePlugins(args, split.deps)).rejects.toThrow(
            /package.json says 0.8.18, plugin\/manifest.json 0.8.17/,
        );
    });

    it('refuses a plugin the lock does not name before touching any repo', async () => {
        const w = world();
        await expect(
            releasePlugins({ ...args, releases: [...args.releases, { id: 'nope' }] }, w.deps),
        ).rejects.toThrow(/no plugin "nope"/);
        expect(w.calls).toEqual([]);
    });

    it('names the id for a repo name and lists the known ids, before touching any repo', async () => {
        const w = world();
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
        await expect(
            releasePlugins(
                { ...args, releases: [...args.releases, { id: 'perfectdark' }] },
                { ...w.deps, lock: repoNamed },
            ),
        ).rejects.toThrow(
            'plugins.lock.json has no plugin "perfectdark"; did you mean "perfect-dark" (repo gameslate-perfectdark)? (known ids: gamecube, ps1, perfect-dark)',
        );
        expect(w.calls).toEqual([]);
    });
    /* 2026-12-18: an n64 release in the main checkout committed another agent's three
     * uncommitted pins (4ea88139) without their manifest copies; CI failed until 7287dc79 */
    const pinStatusCall = (c: Call) =>
        c.cwd === CORE && c.cmd === 'git' && c.args.includes('status');
    it('refuses to start while the core has pins no commit holds, naming the files', async () => {
        const w = world(c =>
            pinStatusCall(c)
                ? { stdout: ' M plugins.lock.json\n M tests/fixtures/plugin-manifests/ps1.json\n' }
                : undefined,
        );
        const refused = releasePlugins(args, w.deps);
        await expect(refused).rejects.toThrow(
            /uncommitted pin changes:\n M plugins.lock.json\n M tests\/fixtures\/plugin-manifests\/ps1.json\nThey may be another agent pinning in this checkout/,
        );
        await expect(refused).rejects.toThrow(/release from a worktree of your own/);
        expect(w.calls.filter(c => !pinStatusCall(c))).toEqual([]);
    });

    it('pins nothing when another agent pinned during the releases, and says how to pin', async () => {
        let checks = 0;
        const w = world(c =>
            pinStatusCall(c) && ++checks === 2 ? { stdout: ' M plugins.lock.json\n' } : undefined,
        );
        await expect(releasePlugins(args, w.deps)).rejects.toThrow(/uncommitted pin changes/);
        expect(w.calls.some(c => c.args.includes('tools/pin-plugin.mjs'))).toBe(false);
        expect(w.logs).toContain(
            'released, not pinned: node tools/pin-plugin.mjs gamecube@0.8.19 ps1@0.4.3',
        );
    });

    it("reads git's status of the lock and the manifest copies, new copies included", async () => {
        /* git with none of the GIT_* a hook sets, so the temporary repo is the one used */
        const outsideGit = Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
        );
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-pins-'));
        const git = (...a: string[]) =>
            spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
                cwd: dir,
                encoding: 'utf8',
                env: outsideGit,
            });
        const copies = path.join(dir, 'tests', 'fixtures', 'plugin-manifests');
        fs.mkdirSync(copies, { recursive: true });
        fs.writeFileSync(path.join(dir, 'plugins.lock.json'), '{}\n');
        fs.writeFileSync(path.join(copies, 'ps1.json'), '{}\n');
        fs.writeFileSync(path.join(dir, 'README'), 'x\n');
        git('init', '-q');
        git('add', '-A');
        git('commit', '-qm', 'first');
        const past = new Error('past the guard');
        const attempt = () => {
            const w = world();
            return releasePlugins(args, {
                ...w.deps,
                coreDir: dir,
                run: (cmd, a, { cwd }) => {
                    if (cmd !== 'git' || cwd !== dir) throw past;
                    const r = git(...a);
                    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
                },
            });
        };
        fs.writeFileSync(path.join(dir, 'README'), 'not a pin\n');
        await expect(attempt()).rejects.toBe(past);
        fs.writeFileSync(path.join(dir, 'plugins.lock.json'), '{"plugins":[]}\n');
        fs.writeFileSync(path.join(copies, 'dreamcast.json'), '{}\n');
        await expect(attempt()).rejects.toThrow(
            /uncommitted pin changes:\n M plugins.lock.json\n\?\? tests\/fixtures\/plugin-manifests\/dreamcast.json\n/,
        );
        /* review of #140: another agent's regenerated index is theirs too */
        git('checkout', '-q', '--', '.');
        fs.rmSync(path.join(copies, 'dreamcast.json'));
        const indexFile = path.join(
            dir,
            'packages',
            'daemon',
            'src',
            'install',
            'known-plugins.json',
        );
        fs.mkdirSync(path.dirname(indexFile), { recursive: true });
        fs.writeFileSync(indexFile, '{}\n');
        await expect(attempt()).rejects.toThrow(
            /uncommitted pin changes:\n\?\? packages\/daemon\/src\/install\/known-plugins.json\n/,
        );
    });
    it('finds the main checkout, where the plugin repos sit beside it, from a worktree too', () => {
        const outsideGit = Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
        );
        const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-main-')));
        const main = path.join(top, 'mabelguide');
        const tree = path.join(top, 'elsewhere', 'wt');
        fs.mkdirSync(main);
        const git = (...a: string[]) =>
            spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
                cwd: main,
                env: outsideGit,
            });
        git('init', '-q');
        git('commit', '-q', '--allow-empty', '-m', 'first');
        git('worktree', 'add', '-q', '--detach', tree);
        expect(mainCheckout(main, outsideGit)).toBe(main);
        expect(mainCheckout(tree, outsideGit)).toBe(main);
    });
});

describe("RELPLUG-13: a plugin's first release", () => {
    const REPO = '/home/user/src/gameslate-newp';
    const SLUG = 'Owner/gameslate-newp';
    const COPY = `${CORE}/tests/fixtures/plugin-manifests/newp.json`;
    const FIRST = ['--summary', 'a new plugin', '--first', `newp=${SLUG}`, 'newp'];
    const newManifest = (id: string) => `{\n    "id": "${id}",\n    "version": "0.1.0"\n}\n`;
    /* newp's repo stands at 0.1.0 with its notes; its release run succeeds; pinning writes its copy */
    const firstWorld = (
        manifestId = 'newp',
        { origin = `https://github.com/${SLUG}.git`, notesCommitted = false } = {},
    ) => {
        const rig: ReturnType<typeof world> = world(call => {
            if (call.args[0] === 'tools/pin-plugin.mjs')
                rig.files.set(COPY, pinnedCopy('0.1.0', 'a'));
            if (call.cmd === 'gh' && call.args.includes(SLUG)) {
                const runs = [{ headBranch: 'v0.1.0', status: 'completed', conclusion: 'success' }];
                return { stdout: JSON.stringify(runs) };
            }
            if (call.args.join(' ') === 'remote get-url origin' && call.cwd === REPO)
                return { stdout: `${origin}\n` };
            /* the notes are new in the repo unless a test says they are committed */
            if (call.args[0] === 'status' && call.args.includes('release-notes/0.1.0.md'))
                return { stdout: notesCommitted ? '' : '?? release-notes/0.1.0.md\n' };
            return undefined;
        });
        rig.files.set(`${REPO}/package.json`, pkg('0.1.0'));
        rig.files.set(`${REPO}/plugin/manifest.json`, newManifest(manifestId));
        rig.files.set(
            `${REPO}/release-notes/0.1.0.md`,
            "# A first one\n\nNothing you'll notice: a first release.\n",
        );
        return rig;
    };

    it('RELPLUG-13: reads --first <id>=<owner>/<repo> for a plugin released in this run', () => {
        expect(parseArgs([...FIRST, 'ps1']).releases).toEqual([
            { id: 'newp', first: SLUG },
            { id: 'ps1' },
        ]);
        for (const bad of ['newp', 'newp=Owner', 'newp=a/b/c', '=Owner/x'])
            expect(() => parseArgs(['--summary', 's', '--first', bad, 'newp'])).toThrow(
                /is not <id>=<owner>\/<repo>/,
            );
        expect(() => parseArgs(['--summary', 's', 'newp', '--first'])).toThrow(
            /is not <id>=<owner>\/<repo>/,
        );
        expect(() => parseArgs(['--summary', 's', '--first', `other=${SLUG}`, 'newp'])).toThrow(
            /--first names "other", which is not released here/,
        );
        expect(() =>
            parseArgs([
                '--summary',
                's',
                '--first',
                `newp=${SLUG}`,
                '--first',
                `newp=${SLUG}`,
                'newp',
            ]),
        ).toThrow(/"newp" is named twice/);
    });

    it('RELPLUG-13: takes an id the lock lacks only with --first, and refuses one it holds', () => {
        expect(() => checkReleaseIds(parseArgs(FIRST), lock)).not.toThrow();
        expect(() => checkReleaseIds(parseArgs(['--summary', 's', 'newp']), lock)).toThrow(
            /no plugin "newp".*known ids: gamecube, ps1.*--first <id>=<owner>\/<repo>/,
        );
        expect(() =>
            checkReleaseIds(parseArgs(['--summary', 's', '--first', `ps1=${SLUG}`, 'ps1']), lock),
        ).toThrow(/"ps1" is already in plugins.lock.json: release it without --first/);
    });

    it('RELPLUG-13: releases at the version its files say, with its notes, and pins it with --first', async () => {
        const rig = firstWorld();
        const released = await releasePlugins(parseArgs(FIRST), rig.deps);
        expect(released).toEqual([{ id: 'newp', version: '0.1.0', raised: [], first: true }]);
        const said = rig.calls.map(line);
        expect(said).toContain(
            `mabelguide: node tools/release-page.mjs check 0.1.0 --repo ${REPO}`,
        );
        expect(
            said.find(
                entry => entry.includes('check-and-commit') && entry.includes('gameslate-newp'),
            ),
        ).toBe(
            'gameslate-newp: yarn run check-and-commit -m chore(release): 0.1.0: A first one package.json plugin/manifest.json release-notes/0.1.0.md',
        );
        /* before the first release, and again after the pull: both for the version as it stands */
        expect(said.filter(entry => entry.includes('release-page.mjs check 0.1.0'))).toHaveLength(
            2,
        );
        expect(said.filter(entry => entry.includes('release-page.mjs check 0.1.1'))).toEqual([]);
        expect(said).toContain('gameslate-newp: git tag v0.1.0');
        expect(said).toContain(
            `mabelguide: node tools/pin-plugin.mjs --first newp=${SLUG} newp@0.1.0`,
        );
        expect(said.at(-1)).toMatch(
            /plugins.lock.json .*tests\/fixtures\/plugin-manifests\/newp.json$/,
        );
        expect(rig.files.get(`${REPO}/package.json`)).toBe(pkg('0.1.0'));
        expect(rig.files.get(`${REPO}/plugin/manifest.json`)).toBe(newManifest('newp'));
    });

    it('RELPLUG-13: a repo whose manifest names another plugin is refused before anything is released', async () => {
        const rig = firstWorld('someone-else');
        await expect(releasePlugins(parseArgs(FIRST), rig.deps)).rejects.toThrow(
            /newp: plugin\/manifest.json names "someone-else", not "newp"/,
        );
        expect(rig.calls.some(call => call.args.includes('tag'))).toBe(false);
        expect(rig.calls.some(call => call.args.includes('push'))).toBe(false);
    });

    it('RELPLUG-13: a folder whose origin is another owner or repo is refused before anything is released', async () => {
        for (const origin of [
            'https://github.com/Other/gameslate-newp.git',
            'git@github.com:Other/gameslate-newp.git',
            'https://github.com/Owner/gameslate-other',
            'https://github.com/gameslate-newp',
        ]) {
            const rig = firstWorld('newp', { origin });
            await expect(releasePlugins(parseArgs(FIRST), rig.deps)).rejects.toThrow(
                /newp: .*'s origin is .*, not Owner\/gameslate-newp/,
            );
            for (const word of ['tag', 'push', 'check-and-commit', 'install'])
                expect(rig.calls.some(call => call.args.includes(word))).toBe(false);
        }
    });

    it('RELPLUG-13: an origin in any of the forms git gives, with the same owner and repo, is taken', async () => {
        for (const origin of [
            `git@github.com:${SLUG}.git`,
            `ssh://git@github.com/${SLUG}`,
            `https://github.com/${SLUG}/`,
            'https://github.com/owner/gameslate-newp.git',
        ]) {
            const rig = firstWorld('newp', { origin });
            await expect(releasePlugins(parseArgs(FIRST), rig.deps)).resolves.toHaveLength(1);
        }
    });

    it('RELPLUG-13: notes and version lines committed already: runs the check, makes no commit, tags', async () => {
        const rig = firstWorld('newp', { notesCommitted: true });
        const released = await releasePlugins(parseArgs(FIRST), rig.deps);
        expect(released).toEqual([{ id: 'newp', version: '0.1.0', raised: [], first: true }]);
        const said = rig.calls.map(line);
        expect(said).toContain('gameslate-newp: yarn run check');
        expect(
            said.some(entry => entry.includes('gameslate-newp: yarn run check-and-commit')),
        ).toBe(false);
        expect(said.indexOf('gameslate-newp: yarn run check')).toBeLessThan(
            said.indexOf('gameslate-newp: git tag v0.1.0'),
        );
        expect(said).toContain('gameslate-newp: git tag v0.1.0');
    });

    it('RELPLUG-15: says the line still to be written by hand, once the pin is committed', async () => {
        const rig = firstWorld();
        await releasePlugins(parseArgs(FIRST), rig.deps);
        expect(rig.logs.at(-1)).toBe(
            "still to write by hand: gameslate-newp in CLAUDE.md's list of plugin repos (the README holds no list of plugins)",
        );
        const plain = world();
        await releasePlugins(args, plain.deps);
        expect(plain.logs.join('\n')).not.toContain('still to write by hand');
    });

    it("RELPLUG-15: a stop after the pin puts the files back and removes the copy that wasn't there", async () => {
        const rig: ReturnType<typeof world> = world(call => {
            if (call.args[0] === 'tools/pin-plugin.mjs') {
                rig.files.set(COPY, pinnedCopy('0.1.0', 'a'));
                rig.files.set(
                    `${CORE}/tests/fixtures/plugin-manifests/gamecube.json`,
                    pinnedCopy('0.8.19', 'b'),
                );
            }
            if (call.cmd === 'gh' && call.args.includes(SLUG)) {
                const runs = [{ headBranch: 'v0.1.0', status: 'completed', conclusion: 'success' }];
                return { stdout: JSON.stringify(runs) };
            }
            if (call.args.join(' ') === 'remote get-url origin' && call.cwd === REPO)
                return { stdout: `https://github.com/${SLUG}\n` };
            return undefined;
        });
        rig.files.set(`${REPO}/package.json`, pkg('0.1.0'));
        rig.files.set(`${REPO}/plugin/manifest.json`, newManifest('newp'));
        rig.files.set(
            `${REPO}/release-notes/0.1.0.md`,
            "# A first one\n\nNothing you'll notice: a first release.\n",
        );
        const both = parseArgs(['--summary', 's', '--first', `newp=${SLUG}`, 'newp', 'gamecube']);
        await expect(releasePlugins(both, rig.deps)).rejects.toThrow(
            /asset code changed since 0\.8\.18/,
        );
        expect(rig.files.has(COPY)).toBe(false);
        expect(rig.files.get(`${CORE}/plugins.lock.json`)).toBe('{ "before": true }\n');
        expect(
            rig.calls.some(call => call.args.includes('check-and-commit') && call.cwd === CORE),
        ).toBe(false);
    });
});
