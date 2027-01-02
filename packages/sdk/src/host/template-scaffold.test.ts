import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { initPlugin } from '../../build/init-plugin.mjs';
import { CORE_COPIES } from '../../../../tools/plugin-core-copies.mjs';
import { SDK_API } from '../index.js';

/*
 * What the mature plugin repos learned, held in every new scaffold
 * (.harness/reviews/template-audit-2026-12-12.md): its own check runs green, the hook and the
 * rules it cites ship, and the copies of the core's files stay the core's.
 */
const ROOT = path.resolve(__dirname, '../../../..');
const TEMPLATE = path.join(ROOT, 'packages/sdk/template');

function scaffold(id = 'demo'): string {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), `mabelguide-${id}`);
    initPlugin({
        dir,
        id,
        name: 'Demo',
        sdkApi: SDK_API,
        sdkVersion: '9.9.9',
        coreVersion: '2.3.0',
    });
    return dir;
}

/* the core's packages stand in for `yarn install`; the repo is init's own, as a player gets it */
function installed(dir: string): string {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    return dir;
}

const git = (dir: string, args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });

/* a child vitest must not think it is a worker of this one, and writes plain text for the
 * assertions to read: CI sets FORCE_COLOR, whose colour codes split "Test Files  N passed"
 * (red on GitHub from 2026-12-12 to 12-13 while the local check passed) */
const childEnv = () => ({
    ...Object.fromEntries(
        Object.entries(process.env).filter(
            ([k]) => !k.startsWith('VITEST') && k !== 'NODE_OPTIONS' && k !== 'FORCE_COLOR',
        ),
    ),
    NO_COLOR: '1',
});

const run = (dir: string, args: string[]) =>
    execFileSync('node', args, { cwd: dir, encoding: 'utf8', env: childEnv(), stdio: 'pipe' });

const scripts = (dir: string) =>
    z
        .object({ scripts: z.record(z.string(), z.string()) })
        .parse(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))).scripts;

describe("a new plugin's own check", () => {
    /* every test the scaffold ships (theme, manifest, notices, env, verify specs, sandbox, pins…)
     * passes on the example as it stands, and its code and tools typecheck */
    it('typechecks, tools included, and passes its own tests', () => {
        const dir = installed(scaffold());
        run(dir, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', '.']);
        /* verbose: vitest's default reporter names no passing file once it isn't on a terminal */
        /* its tests aren't about time: vitest's own 5 s ran out in a loaded check (2026-12-23) */
        const out = run(dir, [
            'node_modules/vitest/vitest.mjs',
            'run',
            '--reporter=verbose',
            '--testTimeout=60000',
        ]);
        expect(out).toMatch(/Test Files {2}\d+ passed \(\d+\)/);
        expect(out).toContain('theme.test.ts');
        expect(out).toContain('verify-specs.test.ts');
    }, 300_000);

    it('TEMPLATE-23: its check fails on a shared_save game whose README names no save, and passes once it does', () => {
        const dir = installed(scaffold());
        const support = path.join(dir, 'plugin/support.json');
        const labelled = fs.readFileSync(support, 'utf8').replace('unit_only', 'shared_save');
        expect(labelled).toContain('"verification": "shared_save"');
        fs.writeFileSync(support, labelled);
        const evidence = () =>
            spawnSync(
                'node',
                [
                    'node_modules/vitest/vitest.mjs',
                    'run',
                    'plugin/verification-evidence.test.ts',
                    '--testTimeout=60000',
                ],
                { cwd: dir, encoding: 'utf8', env: childEnv() },
            );
        const refused = evidence();
        expect(refused.status).toBe(1);
        expect(`${refused.stdout}${refused.stderr}`).toContain(
            'demo-game: Verification names no save with its sha1',
        );
        const save = `\n- A shared save from https://example.org/late.zip (sha1 ${'a'.repeat(40)}).\n`;
        fs.appendFileSync(path.join(dir, 'plugin/README.md'), save);
        expect(evidence().status).toBe(0);
    }, 300_000);

    const vitestOn = (dir: string, file: string) =>
        spawnSync('node', ['node_modules/vitest/vitest.mjs', 'run', file, '--testTimeout=60000'], {
            cwd: dir,
            encoding: 'utf8',
            env: childEnv(),
        });

    it('TEMPLATE-27: its check fails on a README with no Caveats and an "(untested)" outside them, and passes once mended', () => {
        const dir = installed(scaffold());
        const readme = path.join(dir, 'plugin/README.md');
        const original = fs.readFileSync(readme, 'utf8');
        expect(vitestOn(dir, 'plugin/caveats.test.ts').status).toBe(0);
        /* a new game starts by saying what is unseen: the line that says all was seen is a person's, after looking */
        expect(original).toContain('(untested)');
        expect(original.split('\n').map(l => l.trim())).not.toContain(
            'Every value read was seen on screen.',
        );
        fs.writeFileSync(readme, original.replace('## Caveats\n\n', ''));
        const refused = vitestOn(dir, 'plugin/caveats.test.ts');
        expect(refused.status).toBe(1);
        expect(`${refused.stdout}${refused.stderr}`).toContain('demo-game: no ## Caveats before');
        fs.writeFileSync(readme, original);
        expect(vitestOn(dir, 'plugin/caveats.test.ts').status).toBe(0);
        /* a link to a Caveats section that isn't there excuses nothing */
        fs.writeFileSync(
            readme,
            original.replace(/## Caveats\n\n- .*\n/, 'Gold (untested), see [Caveats](#caveats).\n'),
        );
        const linked = vitestOn(dir, 'plugin/caveats.test.ts');
        expect(linked.status).toBe(1);
        expect(`${linked.stdout}${linked.stderr}`).toContain('says "(untested)" outside');
        /* a README naming no game by record or frontmatter is read by its folder's name */
        fs.writeFileSync(readme, original);
        fs.mkdirSync(path.join(dir, 'plugin/extra'));
        fs.writeFileSync(
            path.join(dir, 'plugin/extra/README.md'),
            '# Extra\n\n## Limitations\n\n- none\n',
        );
        const bare = vitestOn(dir, 'plugin/caveats.test.ts');
        expect(bare.status).toBe(1);
        expect(`${bare.stdout}${bare.stderr}`).toContain('extra: no ## Caveats before');
    }, 300_000);

    it('TEMPLATE-28: its check names a mission no test holds, and passes once its id is in held-marks.ts', () => {
        const dir = installed(scaffold());
        const live = path.join(dir, 'plugin/live.ts');
        const mission = "{ id: 'rescue', title: 'Rescue', group: 'side', done: { flag: 'r' } }";
        fs.writeFileSync(
            live,
            fs.readFileSync(live, 'utf8').replace('missions: [],', `missions: [${mission}],`),
        );
        const refused = vitestOn(dir, 'plugin/marks-held.test.ts');
        expect(refused.status).toBe(1);
        expect(`${refused.stdout}${refused.stderr}`).toContain(
            "demo-game: side quest mission:rescue is held by no test of the game's own scripts",
        );
        const held = path.join(dir, 'plugin/held-marks.ts');
        fs.writeFileSync(
            held,
            fs.readFileSync(held, 'utf8').replace('= {}', "= { 'demo-game': ['rescue'] }"),
        );
        /* a bare id names no kind, so it holds nothing */
        expect(vitestOn(dir, 'plugin/marks-held.test.ts').status).toBe(1);
        fs.writeFileSync(
            held,
            fs.readFileSync(held, 'utf8').replace("['rescue']", "['mission:rescue']"),
        );
        expect(vitestOn(dir, 'plugin/marks-held.test.ts').status).toBe(0);
    }, 300_000);

    it("TEMPLATE-61: its check records a pack's ordered list, fails when a later version moves a fact, and passes when one is added at the end", () => {
        const dir = installed(scaffold());
        const live = path.join(dir, 'plugin/live.ts');
        const original = fs.readFileSync(live, 'utf8');
        const declare = (ids: string) =>
            fs.writeFileSync(
                live,
                original.replace(
                    'world: { unitsPerMeter: 1 },',
                    `world: { unitsPerMeter: 1 }, orderedLists: { people: [${ids}] },`,
                ),
            );
        const check = (record: boolean) =>
            spawnSync(
                'node',
                [
                    'node_modules/vitest/vitest.mjs',
                    'run',
                    'plugin/list-places.test.ts',
                    '--silent=false',
                ],
                {
                    cwd: dir,
                    encoding: 'utf8',
                    env: { ...childEnv(), ...(record ? { MABEL_RECORD_LIST_PLACES: '1' } : {}) },
                },
            );
        const recorded = path.join(dir, 'plugin/list-places.json');
        /* a repo with no list warns, and passes */
        const bare = check(false);
        expect(bare.status).toBe(0);
        expect(`${bare.stdout}${bare.stderr}`).toContain('no ordered list declared by: demo-game');
        declare("'a', 'b'");
        expect(check(false).status).toBe(0);
        expect(check(true).status).toBe(0);
        expect(JSON.parse(fs.readFileSync(recorded, 'utf8'))).toEqual({
            'demo-game': { people: ['a', 'b'] },
        });
        declare("'a', 'b', 'c'");
        expect(check(false).status).toBe(0);
        declare("'c', 'a', 'b'");
        const moved = check(false);
        expect(moved.status).toBe(1);
        expect(`${moved.stdout}${moved.stderr}`).toContain('was place 0, is now place 1');
        /* nothing is written while a fact has moved */
        expect(check(true).status).toBe(1);
        expect(JSON.parse(fs.readFileSync(recorded, 'utf8'))).toEqual({
            'demo-game': { people: ['a', 'b'] },
        });
    }, 300_000);

    it('TEMPLATE-25: its check runs the pack checks on a game no list names yet, and passes once it is mended', () => {
        const dir = installed(scaffold());
        const pack = (chip: string) => `import type { GamePack } from '@mabelguide/sdk';
export const nextPack: GamePack = {
    id: 'next-game',
    title: 'Next Game',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [], counters: [], missions: [], pinRules: [], collectibles: [], flagSets: [], inventoryLayouts: [],
        chips: [{ id: 'c', label: '${chip}', prompt: 'How do I win?' }],
        reference: [{ id: 'r', title: 'Bosses', entries: [{ id: 'o', title: 'Orrin', revealWhen: { flag: 'met' } }] }],
    },
};
`;
        fs.mkdirSync(path.join(dir, 'plugin/next-game'));
        const check = (chip: string) => {
            fs.writeFileSync(path.join(dir, 'plugin/next-game/pack.ts'), pack(chip));
            return spawnSync(
                'node',
                [
                    'node_modules/vitest/vitest.mjs',
                    'run',
                    'plugin/unlisted-games.test.ts',
                    '--testTimeout=60000',
                ],
                { cwd: dir, encoding: 'utf8', env: childEnv() },
            );
        };
        const refused = check('Beat Orrin?');
        expect(refused.status).toBe(1);
        expect(`${refused.stdout}${refused.stderr}`).toContain(
            'next-game: chip c: "Beat Orrin?" names reference o',
        );
        expect(check('Beat him?').status).toBe(0);
    }, 300_000);

    /* core and plugin checks share the machine: each waits for the others and holds the marker */
    it('waits for a quiet machine before its full check, as the core does', () => {
        const s = scripts(scaffold());
        /* `run`: under Yarn 1, in a CI without the packageManager pin, it still runs the script */
        expect(s.check).toBe('node tools/wait-for-quiet.mjs -- yarn run check:run');
        /* not wrapped: its `yarn run check` waits here, and `--remote` must not wait here at all */
        expect(s['check-and-commit']).toBe('node tools/check-and-commit.mjs');
    });

    it('runs support in its check, and support is in the release too', () => {
        const dir = scaffold();
        /* the tests run through the tool that records the gated ones, and it ends the check (RELPAGE-17) */
        expect(scripts(dir)['check:run']).toMatch(
            /&& node tools\/gated-tests\.mjs run && .*&& yarn support && node tools\/gated-tests\.mjs report$/,
        );
        expect(scripts(dir).support).toBe('mabel-plugin support plugin --built dist/demo');
        const release = fs.readFileSync(path.join(dir, '.github/workflows/release.yml'), 'utf8');
        expect(release).toContain('- run: yarn run check');
        expect(release).not.toContain('yarn typecheck && yarn test');
        for (const workflow of ['ci.yml', 'release.yml'])
            expect(
                fs.readFileSync(path.join(dir, '.github/workflows', workflow), 'utf8'),
            ).toContain('- run: yarn install --immutable');
    });

    it("RELPAGE-26: holds the coming release's notes to what changed, before the long checks", () => {
        const dir = scaffold();
        expect(scripts(dir)['check:run']).toMatch(/^node tools\/release-fit\.mjs && /);
    });

    /* tools/registry-specs.ts and the like run under plain node, so they import with .ts */
    it('typechecks tools/', () => {
        const tsconfig = z
            .object({
                compilerOptions: z.object({ allowImportingTsExtensions: z.literal(true) }),
                include: z.array(z.string()),
            })
            .parse(JSON.parse(fs.readFileSync(path.join(scaffold(), 'tsconfig.json'), 'utf8')));
        expect(tsconfig.include).toEqual(expect.arrayContaining(['plugin/**/*', 'tools/**/*.ts']));
    });
});

describe("a new plugin's repository", () => {
    /* its tests scan what git tracks: outside a repo they died with git's exit 128 (2026-12-12) */
    it('is a git repository with its files staged and the hook on', () => {
        const dir = scaffold();
        expect(git(dir, ['rev-parse', '--show-toplevel']).trim()).toBe(fs.realpathSync(dir));
        expect(git(dir, ['config', 'core.hooksPath']).trim()).toBe('.githooks');
        expect(git(dir, ['ls-files']).split('\n')).toEqual(
            expect.arrayContaining([
                'plugin/live.ts',
                '.githooks/pre-commit',
                '.env.local.example',
            ]),
        );
    });

    it('takes a folder holding only a .git, keeping that repository', () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        fs.mkdirSync(dir);
        execFileSync('git', ['init', '-q', '-b', 'trunk'], { cwd: dir });
        initPlugin({
            dir,
            id: 'p',
            name: 'P',
            sdkApi: SDK_API,
            sdkVersion: '1.0.0',
            coreVersion: '2.3.0',
        });
        expect(git(dir, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe('trunk');
        expect(git(dir, ['ls-files'])).toContain('plugin/live.ts');
    });

    it('refuses a folder holding anything else', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-'));
        fs.writeFileSync(path.join(dir, 'notes.txt'), '');
        expect(() =>
            initPlugin({
                dir,
                id: 'p',
                name: 'P',
                sdkApi: SDK_API,
                sdkVersion: '1.0.0',
                coreVersion: '2.3.0',
            }),
        ).toThrow(/isn't empty \(it holds notes\.txt\)/);
    });
});

describe("a new plugin's hook", () => {
    /* git skips a hook that isn't executable, and copying a file drops the bit (2026-12-12) */
    it('installs an executable pre-commit hook through postinstall', () => {
        const dir = scaffold();
        const hook = path.join(dir, '.githooks/pre-commit');
        expect(fs.statSync(hook).mode & 0o111).toBe(0o111);
        /* no `|| true`: a postinstall that can't set the hook fails the install, not silently */
        expect(scripts(dir).postinstall).toBe('git config core.hooksPath .githooks');
        const text = fs.readFileSync(hook, 'utf8');
        expect(text).toContain('node tools/check-and-commit.mjs --tree-checked && exit 0');
        expect(text).not.toMatch(/\.nvm|\/home\//);
    });

    it('refuses a staged .env file and a token, and lets the example through', () => {
        const dir = scaffold();
        /* only the secret checks: stop the hook before the identity check and the plugin's check */
        const hook = fs
            .readFileSync(path.join(dir, '.githooks/pre-commit'), 'utf8')
            .replace(/^node tools\/identity-check[\s\S]*$/m, 'exit 0\n');
        const hookFile = path.join(dir, 'secrets-hook.sh');
        fs.writeFileSync(hookFile, hook);
        const staged = (file: string, text: string) => {
            fs.writeFileSync(path.join(dir, file), text);
            execFileSync('git', ['add', '-f', file], { cwd: dir });
            /* the hook's own words, so a refusal for another reason (a broken script) fails here */
            const result = spawnSync('sh', [hookFile], { cwd: dir, encoding: 'utf8' });
            try {
                return result.status === 0 ? 'passed' : result.stderr.trim();
            } finally {
                execFileSync('git', ['rm', '-q', '--cached', file], { cwd: dir });
            }
        };
        expect(staged('.env.local.example', 'A=1\n')).toBe('passed');
        expect(staged('.env.local', 'A=1\n')).toBe(
            'pre-commit: refusing to commit .env files (local secrets).',
        );
        /* git quotes a non-ASCII path ("…\303\251/….example"), which hid the example's ending */
        fs.mkdirSync(path.join(dir, 'café'));
        expect(staged('café/.env.local.example', 'A=1\n')).toBe('passed');
        expect(staged('notes.ts', `const t = 'ghp_${'a'.repeat(36)}';\n`)).toBe(
            'pre-commit: the staged changes contain something shaped like a token; remove it.',
        );
        expect(staged('notes.ts', "const t = 'nothing secret';\n")).toBe('passed');
    });
});

describe("a new plugin's identity check (IDENT-13)", () => {
    const noGitEnv = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
    );
    /* a repo made under `who`, as init finds it: its git config is the person scaffolding */
    function scaffoldAs(who: { name: string; email: string } | undefined) {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'mabelguide-who');
        fs.mkdirSync(dir);
        git(dir, ['init', '-q']);
        if (who) {
            git(dir, ['config', 'user.name', who.name]);
            git(dir, ['config', 'user.email', who.email]);
        }
        const declared = initPlugin({
            dir,
            id: 'who',
            name: 'Who',
            sdkApi: SDK_API,
            sdkVersion: '9.9.9',
            coreVersion: '2.3.0',
        });
        return { dir, declared };
    }
    /* the hook up to and including its identity step: what refuses a commit by an undeclared person */
    function hookStatus(dir: string): number | null {
        const hook = fs
            .readFileSync(path.join(dir, '.githooks/pre-commit'), 'utf8')
            .replace(/^node tools\/check-and-commit[\s\S]*$/m, 'exit 0\n');
        const hookFile = path.join(dir, 'identity-hook.sh');
        fs.writeFileSync(hookFile, hook);
        return spawnSync('sh', [hookFile], { cwd: dir, encoding: 'utf8', env: noGitEnv }).status;
    }
    const SAM = { name: 'Sam Contributor', email: 'sam@users.noreply.example.com' };

    it('IDENT-13: a scaffold made under another identity declares it, and that person can commit', () => {
        const { dir, declared } = scaffoldAs(SAM);
        expect(declared).toEqual(SAM);
        const mailmap = fs.readFileSync(path.join(dir, '.mailmap'), 'utf8');
        expect(mailmap).toContain('Sam Contributor <sam@users.noreply.example.com>\n');
        /* not this project's maintainer: the template carries no one's name */
        expect(mailmap).not.toContain('Ryandev');
        expect(hookStatus(dir)).toBe(0);
        /* someone else on the same clone is still refused */
        git(dir, ['config', 'user.email', 'sam@private.example.com']);
        expect(hookStatus(dir)).toBe(1);
    });

    it('IDENT-13: with no git identity the .mailmap declares no one but Claude, and says so', () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-'));
        const saved = { ...process.env };
        /* no global or system git config to supply an identity */
        Object.assign(process.env, {
            HOME: home,
            GIT_CONFIG_GLOBAL: path.join(home, 'none'),
            GIT_CONFIG_NOSYSTEM: '1',
        });
        try {
            const { dir, declared } = scaffoldAs(undefined);
            expect(declared).toBeUndefined();
            const mailmap = fs.readFileSync(path.join(dir, '.mailmap'), 'utf8');
            expect(mailmap).toContain('# no git identity was set');
            expect(mailmap).not.toContain('{{');
        } finally {
            for (const key of ['HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'])
                if (saved[key] === undefined) delete process.env[key];
                else process.env[key] = saved[key];
        }
    });
});

describe("a new plugin's machine settings", () => {
    it('tracks .env.local.example and ignores .env.local and coverage/', () => {
        const dir = scaffold();
        const ignored = (file: string) => {
            try {
                execFileSync('git', ['check-ignore', '-q', file], { cwd: dir });
                return true;
            } catch {
                return false;
            }
        };
        expect(fs.existsSync(path.join(dir, '.env.local.example'))).toBe(true);
        expect(ignored('.env.local.example')).toBe(false);
        expect(ignored('.env.local')).toBe(true);
        expect(ignored('coverage/index.html')).toBe(true);
    });

    it.each(
        CORE_COPIES.filter(([file]) => file.startsWith('tools/local-env.')).map(
            ([file, core]): [string, string] => [file, core],
        ),
    )("carries the core's %s, unchanged", (file, core) => {
        expect(fs.readFileSync(path.join(scaffold(), file), 'utf8')).toBe(
            fs.readFileSync(path.join(ROOT, core), 'utf8'),
        );
    });

    it('TEMPLATE-01: its README has CI and Release badges under the title, for its own repo', () => {
        const lines = fs
            .readFileSync(path.join(scaffold('badge'), 'README.md'), 'utf8')
            .split('\n');
        const repo = 'https://github.com/mabelguide/mabelguide-badge/actions/workflows';
        expect(lines[0]).toBe('# mabelguide-badge');
        const row = lines.slice(1, 4).find(l => l.includes('badge.svg')) ?? '';
        expect(row).toContain(`[![CI](${repo}/ci.yml/badge.svg?branch=main)](${repo}/ci.yml`);
        expect(row).toContain(`[![Release](${repo}/release.yml/badge.svg)](${repo}/release.yml)`);
        expect(row).not.toContain('{{');
    });

    it('TEMPLATE-17: its README shows the Audit badge beside CI and Release, for its own repo', () => {
        const lines = fs
            .readFileSync(path.join(scaffold('nightly'), 'README.md'), 'utf8')
            .split('\n');
        const repo = 'https://github.com/mabelguide/mabelguide-nightly/actions/workflows';
        const row = lines.slice(1, 4).find(l => l.includes('badge.svg')) ?? '';
        expect(row).toContain(
            `[![Audit](${repo}/audit.yml/badge.svg?branch=main)](${repo}/audit.yml?query=branch%3Amain)`,
        );
        expect(row).toContain('[![CI](');
        expect(row).toContain('[![Release](');
    });

    it("TEMPLATE-17: it has the core's nightly audit workflow and the tools it runs, unchanged", () => {
        const dir = scaffold();
        const files = [
            '.github/workflows/audit.yml',
            'tools/audit-issues.mjs',
            'tools/audit-issues.d.mts',
            'tools/audit-sync.mjs',
        ];
        for (const file of files) {
            expect(fs.readFileSync(path.join(dir, file), 'utf8')).toBe(
                fs.readFileSync(path.join(ROOT, file), 'utf8'),
            );
            expect(CORE_COPIES.map(([f]) => f)).toContain(file);
        }
        const text = fs.readFileSync(path.join(dir, '.github/workflows/audit.yml'), 'utf8');
        expect(text).toMatch(/^on:\n {2}schedule:[\s\S]*\n {2}workflow_dispatch:/m);
        expect(text).toMatch(/^permissions:\n {2}contents: read\n/m);
        expect(text).toMatch(/^ {4}permissions:\n {6}issues: write\n/m);
        expect(text).not.toMatch(/secrets\./);
        for (const m of text.matchAll(/uses: (\S+)/g)) expect(m[1]).toMatch(/@[0-9a-f]{40}$/);
    });

    it("TEMPLATE-11: its README carries the core's disclaimer and a link to its own issues", () => {
        const readme = fs.readFileSync(path.join(scaffold('claim'), 'README.md'), 'utf8');
        const core = fs.readFileSync(path.join(ROOT, 'docs/credits.md'), 'utf8');
        const disclaimer =
            /## Disclaimer\n\n([\s\S]*?)\n\nIf you hold rights/.exec(core)?.[1] ?? '';
        expect(disclaimer).toContain('unofficial');
        expect(readme).toContain(disclaimer);
        expect(readme).toContain('https://github.com/mabelguide/mabelguide-claim/issues/new');
    });

    it("TEMPLATE-12: it has the sdk's LICENSE file", () => {
        expect(fs.readFileSync(path.join(scaffold(), 'LICENSE'), 'utf8')).toBe(
            fs.readFileSync(path.join(ROOT, 'packages/sdk/LICENSE'), 'utf8'),
        );
    });

    it('TEMPLATE-13: its lint caps count a new file git does not ignore, tracked or not', () => {
        /* Why: lint-caps linted only tracked files, so a new file's warning showed first in the
         * full check and cost a failed run in a plugin repo (testing.md, "Policy scans") */
        const dir = installed(scaffold('newfile'));
        const outsideGit = Object.fromEntries(
            Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
        );
        const lintCaps = () =>
            spawnSync('node', ['tools/lint-caps.mjs'], {
                cwd: dir,
                encoding: 'utf8',
                env: outsideGit,
            });
        git(dir, ['add', '.']);
        expect(lintCaps().status).toBe(0);
        fs.writeFileSync(
            path.join(dir, 'plugin/untracked-cast.ts'),
            'export const n = JSON.parse("1") as number;\n',
        );
        expect(git(dir, ['ls-files', '--', 'plugin/untracked-cast.ts'])).toBe('');
        const over = lintCaps();
        expect(over.status).toBe(1);
        expect(over.stderr).toMatch(/plugin: (errors|warnings) \d+ > cap 0/);
        /* a new file git ignores is not linted */
        fs.rmSync(path.join(dir, 'plugin/untracked-cast.ts'));
        fs.mkdirSync(path.join(dir, 'private'), { recursive: true });
        fs.writeFileSync(
            path.join(dir, 'private/ignored-cast.ts'),
            'export const n = JSON.parse("1") as number;\n',
        );
        expect(lintCaps().status).toBe(0);
    }, 120_000);

    it("TEMPLATE-14: its tests have the core's 30 s timeouts, not vitest's 5 s", () => {
        /* Why: a plugin release failed on GitHub when an ordinary test ran past 5 s on a slow
         * runner; the core has had 30 s since #248 (testing.md, "Time under load") */
        const config = fs.readFileSync(path.join(scaffold('slow'), 'vitest.config.ts'), 'utf8');
        expect(config).toMatch(/testTimeout: 30_000/);
        expect(config).toMatch(/hookTimeout: 30_000/);
    });

    /* the same test: its self-exclusion is any folder's machine-paths.test.ts */
    it("carries the core's machine-paths test", () => {
        expect(fs.readFileSync(path.join(scaffold(), 'plugin/machine-paths.test.ts'), 'utf8')).toBe(
            fs.readFileSync(path.join(ROOT, 'tests/machine-paths.test.ts'), 'utf8'),
        );
    });
});

/* The rule files' units: a heading, a table row, a bullet with its continuation lines, or a
 * paragraph; a fenced block stays with what it follows. */
export function ruleItems(markdown: string): string[] {
    const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '');
    const items: string[] = [];
    let current: string[] = [];
    let fenced = false;
    const flush = () => {
        if (current.length > 0) items.push(current.join('\n'));
        current = [];
    };
    for (const line of body.split('\n')) {
        if (line.startsWith('```')) fenced = !fenced;
        else if (!fenced && line.trim() === '') {
            flush();
            continue;
        } else if (!fenced && /^(#|\||- |\d+\. )/.test(line)) flush();
        current.push(line);
    }
    flush();
    return items;
}

const RULES = path.join(TEMPLATE, 'claude/rules');
const ruleFiles = fs.readdirSync(RULES).filter(f => f.endsWith('.md'));

describe('the rules a plugin repo gets', () => {
    it('splits a rule into its units', () => {
        expect(
            ruleItems('---\nd: x\n---\n# T\n\nPara\nmore.\n- a\n  b\n- c\n\n| x |\n| y |\n'),
        ).toEqual(['# T', 'Para\nmore.', '- a\n  b', '- c', '| x |', '| y |']);
    });

    it('ships the rules the tests and skills cite', () => {
        expect(ruleFiles.sort()).toEqual(
            [
                'commits-and-releases.md',
                'data-licensing.md',
                'fail-loud.md',
                'memory-offsets.md',
                'principles.md',
                'testing.md',
                'typescript.md',
            ].sort(),
        );
    });

    /* word for word, so a rule changed in the core can't silently differ in a plugin repo; a
     * plugin repo gets the change through `yarn plugins:claude --write` */
    it.each(ruleFiles)('%s is the core rule, word for word, in the parts it carries', file => {
        const text = fs.readFileSync(path.join(RULES, file), 'utf8');
        expect(text).toMatch(/^---\ndescription: .+\n/);
        const core = new Set(
            ruleItems(fs.readFileSync(path.join(ROOT, '.claude/rules', file), 'utf8')),
        );
        const own = ruleItems(text).filter(item => !item.startsWith('> '));
        expect(own.filter(item => !core.has(item))).toEqual([]);
        expect(ruleItems(text).filter(item => item.startsWith('> '))).toHaveLength(1);
    });
});

/* `docs/emulator-driving.md` (in the core repo): a document a plugin repo doesn't have says so */
const MD_REF = /(?<![\w./<>*{}-])((?:\.?[\w-]+\/)*[\w.-]+\.md)\b/g;
const IN_CORE = '(in the core repo)';

/** Every `.md` the text names that `exists` doesn't find and isn't marked as the core's. */
export function danglingDocRefs(text: string, exists: (ref: string) => boolean): string[] {
    return [...text.matchAll(MD_REF)].flatMap(m => {
        const ref = m[1] ?? '';
        /* the mark follows the name at once: after its closing backtick, across a line break */
        const after = text.slice((m.index ?? 0) + m[0].length).replace(/^`?[\s*/#]*/, '');
        const marked = after.startsWith(IN_CORE);
        return exists(ref) || marked ? [] : [ref];
    });
}

/* what a reader sees of a file: all of a Markdown file, the comments of code */
function prose(file: string, text: string): string {
    if (file.endsWith('.md') || file.endsWith('gitignore')) return text;
    return text
        .split('\n')
        .filter(line => /^\s*(\/\*|\*|\/\/|#)/.test(line))
        .join('\n');
}

describe('documents the template names', () => {
    it('finds a document that is neither there nor marked', () => {
        const exists = (ref: string) => ref === 'README.md';
        expect(
            danglingDocRefs(
                'See README.md, `docs/a.md` (in the core repo), and docs/b.md.\n' +
                    ' * `docs/c.md`\n * (in the core repo); plugin/<game>/README.md',
                exists,
            ),
        ).toEqual(['docs/b.md']);
    });

    it("names only documents a new plugin repo has, or marks them as the core repo's", () => {
        const dir = scaffold();
        const files = fs
            .readdirSync(dir, { recursive: true, encoding: 'utf8' })
            .filter(f => fs.statSync(path.join(dir, f)).isFile());
        const exists = (ref: string) => {
            const plain = ref.replace(/^\.\//, '');
            return files.some(f => f === plain || f.endsWith(`/${plain}`));
        };
        /* the rules are the core's text, its paths the core's (their own note says so) */
        const read = files.filter(f => !f.startsWith('.claude/rules/'));
        const dangling = read.flatMap(f =>
            danglingDocRefs(prose(f, fs.readFileSync(path.join(dir, f), 'utf8')), exists).map(
                ref => `${f}: ${ref}`,
            ),
        );
        expect(dangling).toEqual([]);
    });
});
