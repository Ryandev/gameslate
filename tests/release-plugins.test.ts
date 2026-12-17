import { describe, expect, it } from 'vitest';
import {
    POLL_MS,
    RELEASE_WAIT_MS,
    nextPatch,
    parseArgs,
    releasePlugins,
    withVersion,
} from '../tools/release-plugins.mjs';
import type { ReleaseDeps, RunResult } from '../tools/release-plugins.mjs';

const CORE = '/home/user/src/gameslate';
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
const pkg = (v: string) => `{\n  "name": "x",\n  "version": "${v}",\n  "private": true\n}\n`;
const manifest = (v: string) => `{\n    "id": "x",\n    "version": "${v}",\n    "sdkApi": 5\n}\n`;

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
            if (cmd === 'gh') {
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
        readFile: f => {
            const text = files.get(f);
            if (text === undefined) throw new Error(`no ${f}`);
            return text;
        },
        writeFile: (f, text) => void files.set(f, text),
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        log: line => void logs.push(line),
        coreDir: CORE,
        lock,
    };
    return { deps, files, calls, logs };
}

const args = parseArgs([
    '--summary',
    'rewards apart',
    '--trailer',
    'Co-Authored-By: A <a@example.com>',
    'gamecube=the guide states amounts',
    'ps1=tiers',
]);
const line = (c: Call) => `${c.cwd.split('/').pop()}: ${c.cmd} ${c.args.join(' ')}`;

describe('release-plugins', () => {
    it('parses the releases, the summary and the trailers', () => {
        expect(args).toEqual({
            releases: [
                { id: 'gamecube', note: 'the guide states amounts' },
                { id: 'ps1', note: 'tiers' },
            ],
            summary: 'rewards apart',
            trailers: ['Co-Authored-By: A <a@example.com>'],
        });
    });

    it.each([
        [['--summary', 's', 'gamecube'], '"gamecube" is not <id>="<release note>"'],
        [['--summary', 's', 'gamecube='], '"gamecube=" is not'],
        [['--summary', 's', 'gamecube 0.8.18=x'], '"gamecube 0.8.18=x" is not'],
        [['--summary', 's', 'a=x', 'a=y'], '"a" is named twice'],
        [['--summary', 's'], 'name at least one plugin'],
        [['a=x'], '--summary is required'],
        [['a=x', '--summary'], '--summary needs a value'],
    ])('refuses %j', (argv, message) => {
        expect(() => parseArgs(argv)).toThrow(message);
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
            { id: 'gamecube', version: '0.8.19' },
            { id: 'ps1', version: '0.4.3' },
        ]);
        const auth = '-c credential.helper= -c credential.helper=!gh auth git-credential';
        const message = (s: string) => `${s}\n\nCo-Authored-By: A <a@example.com>`;
        const release = (id: string, v: string, note: string) => [
            `gameslate-${id}: git ${auth} pull -q --ff-only`,
            `gameslate-${id}: git status --porcelain -- package.json plugin/manifest.json`,
            `gameslate-${id}: yarn install`,
            `gameslate-${id}: yarn run check-and-commit -m ${message(`chore(release): ${v}: ${note}`)} package.json plugin/manifest.json`,
            `gameslate-${id}: git tag v${v}`,
            `gameslate-${id}: git ${auth} push -q origin main v${v}`,
        ];
        const gh = (id: string) =>
            `gameslate-${id}: gh run list --repo Owner/gameslate-${id} --workflow release.yml --limit 10 --json headBranch,status,conclusion`;
        expect(w.calls.map(line)).toEqual([
            ...release('gamecube', '0.8.19', 'the guide states amounts'),
            gh('gamecube'),
            gh('gamecube'),
            ...release('ps1', '0.4.3', 'tiers'),
            gh('ps1'),
            gh('ps1'),
            'gameslate: node tools/pin-plugin.mjs gamecube@0.8.19 ps1@0.4.3',
            'gameslate: yarn build',
            'gameslate: yarn ui:demo',
            'gameslate: node tools/demo-stamp.mjs check-lock',
            `gameslate: yarn check-and-commit -m ${message('chore(plugins): pin gamecube 0.8.19, ps1 0.4.3 (rewards apart)')} plugins.lock.json tests/fixtures/plugin-manifests/gamecube.json tests/fixtures/plugin-manifests/ps1.json`,
        ]);
        expect(w.files.get('/home/user/src/gameslate-gamecube/package.json')).toBe(pkg('0.8.19'));
        expect(w.files.get('/home/user/src/gameslate-gamecube/plugin/manifest.json')).toBe(
            manifest('0.8.19'),
        );
        expect(w.files.get('/home/user/src/gameslate-ps1/plugin/manifest.json')).toBe(
            manifest('0.4.3'),
        );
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
        const after = w.calls.slice(w.calls.findIndex(c => c.cwd.endsWith('ps1')));
        expect(after.some(c => c.args.includes('tag') || c.args.includes('push'))).toBe(false);
        expect(w.calls.some(c => c.cwd === CORE)).toBe(false);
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
            'pinned, not committed: once yarn build && yarn ui:demo pass, yarn check-and-commit -m "<message>" plugins.lock.json tests/fixtures/plugin-manifests/gamecube.json tests/fixtures/plugin-manifests/ps1.json',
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
            /gamecube 0.8.19: the release run ended failure/,
        );
        expect(w.calls.some(c => c.cwd === CORE)).toBe(false);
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
            c.args.includes('status') ? { stdout: ' M plugin/manifest.json\n' } : undefined,
        );
        await expect(releasePlugins(args, dirty.deps)).rejects.toThrow(/uncommitted changes/);
        expect(dirty.calls.some(c => c.args.includes('install'))).toBe(false);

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
            releasePlugins(
                { ...args, releases: [...args.releases, { id: 'nope', note: 'n' }] },
                w.deps,
            ),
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
                { ...args, releases: [...args.releases, { id: 'perfectdark', note: 'n' }] },
                { ...w.deps, lock: repoNamed },
            ),
        ).rejects.toThrow(
            'plugins.lock.json has no plugin "perfectdark"; did you mean "perfect-dark" (repo gameslate-perfectdark)? (known ids: gamecube, ps1, perfect-dark)',
        );
        expect(w.calls).toEqual([]);
    });
});
