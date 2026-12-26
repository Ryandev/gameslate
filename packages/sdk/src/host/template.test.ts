import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { initPlugin } from '../../build/init-plugin.mjs';
import { decide, parseAllowlist } from '../../template/tools/audit-deps.mjs';
import { Bytes, checkCatalogue, PluginManifestSchema, SDK_API } from '../index.js';
import {
    checkPluginSupport,
    inspectPlugin,
    loadQuickJs,
    readPluginManifest,
    validatePlugin,
} from './index.js';
import { roomyClock } from './testing/roomy-clock.js';

/* `gameslate-plugin init`'s template must build and pass the core's checks as it stands. */
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@gameslate/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@gameslate/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
    zod: path.join(ROOT, 'node_modules/zod'),
};

/* each test scaffolds a plugin, writing its whole template: about 150 ms here, 7 s in a loaded
 * full check (2026-12-17), past vitest's 5 s. Room, not a budget (testing.md, "Time under load") */
describe('the plugin template', { timeout: 30_000 }, () => {
    it('scaffolds a plugin that builds, passes the checks, and reads in the sandbox', async () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'my-plugin');
        initPlugin({
            dir,
            id: 'demo',
            name: 'Demo',
            sdkApi: SDK_API,
            sdkVersion: '9.9.9',
            coreVersion: '2.3.0',
        });
        expect(fs.existsSync(path.join(dir, '.gitignore'))).toBe(true);
        expect(fs.existsSync(path.join(dir, '.github/workflows/ci.yml'))).toBe(true);
        /* FRESH-01: the install age gate comes with the scaffold */
        expect(fs.readFileSync(path.join(dir, '.yarnrc.yml'), 'utf8')).toMatch(
            /^npmMinimalAgeGate: 10080$/m,
        );
        /* the release uploads the zip, its hash and the published manifest players add by URL */
        const releaseYml = fs.readFileSync(path.join(dir, '.github/workflows/release.yml'), 'utf8');
        expect(releaseYml).toContain('yarn build --release release');
        expect(releaseYml).toContain('release/manifest.json');
        expect(
            JSON.parse(fs.readFileSync(path.join(dir, 'plugin/manifest.json'), 'utf8')).sdkApi,
        ).toBe(SDK_API);
        expect(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).toContain(
            '"@gameslate/sdk": "^9.9.9"',
        );
        /* registry data the plugin carries is copied into the build as it is */
        const gameDir = path.join(dir, 'plugin/registry/games/demo-game');
        fs.mkdirSync(gameDir, { recursive: true });
        const gameManifest = {
            schemaVersion: 1,
            gameId: 'demo-game',
            requiresStateSchema: 2,
            title: 'Demo',
            capabilities: ['location'],
            locations: {},
            items: {},
        };
        fs.writeFileSync(path.join(gameDir, 'manifest.json'), JSON.stringify(gameManifest));
        fs.writeFileSync(path.join(dir, 'THIRD_PARTY_NOTICES.md'), '# Notices\n');
        const out = path.join(dir, 'dist/demo');
        const release = path.join(dir, 'release');
        await buildPlugin({
            srcDir: path.join(dir, 'plugin'),
            outDir: out,
            testedWith: ['2.3.0'],
            alias,
            release,
        });
        /* the published manifest is the built one plus the zip's name and hash */
        const zip = fs.readFileSync(path.join(release, 'demo-0.1.0.zip'));
        const zipSha = createHash('sha256').update(zip).digest('hex');
        const published = PluginManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8')),
        );
        expect(published.bundle).toEqual({ url: 'demo-0.1.0.zip', sha256: zipSha });
        const { bundle: _, ...rest } = published;
        expect(rest).toEqual(
            PluginManifestSchema.parse(
                JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')),
            ),
        );
        expect(fs.readFileSync(path.join(release, 'demo-0.1.0.zip.sha256'), 'utf8')).toBe(
            `${zipSha}  demo-0.1.0.zip\n`,
        );
        /* the test sits beside the code in plugin/, and the bundle takes only what live.ts reaches */
        expect(fs.existsSync(path.join(dir, 'plugin/live.test.ts'))).toBe(true);
        const built = fs.readdirSync(out, { recursive: true, encoding: 'utf8' });
        expect(built.filter(f => f.includes('.test.'))).toEqual([]);
        for (const f of built.filter(f => f.endsWith('.js')))
            expect(fs.readFileSync(path.join(out, f), 'utf8')).not.toContain(
                'reads health in the sandbox',
            );
        const read = readPluginManifest(out);
        if ('problem' in read) throw new Error(read.problem);
        /* the plugin loads in its sandbox with room: its 3 s load budget ran out in a loaded
         * full check (2026-12-17, "loading: interrupted") */
        const plugin = inspectPlugin(await loadQuickJs(), out, read.manifest, {
            coreVersion: '2.3.0',
            log: () => {},
            now: roomyClock,
        });
        if (typeof plugin === 'string') throw new Error(plugin);
        expect(plugin.warnings).toEqual([]);
        expect(plugin.registryGames).toEqual(['demo-game']);
        /* the bundled packages' licences, and the repo's notices, travel with the build */
        const licences = fs.readFileSync(path.join(out, 'THIRD_PARTY_LICENSES.txt'), 'utf8');
        expect(licences).toMatch(/^demo 0\.1\.0: third-party licences\n/);
        expect(licences).toMatch(/\nzod \d+\.\d+\.\d+\n/);
        expect(licences).toContain('MIT License');
        expect(fs.readFileSync(path.join(out, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toBe(
            '# Notices\n',
        );
        const session = plugin.live.sources[0]?.createSession({
            buildId: '0000000000000000000000000000000000000000',
            commandLine: [],
            moduleBase: 0n,
            read: () => new Bytes(Uint8Array.of(73, 0, 0, 0)),
            isValidRange: () => true,
            resolveSymbol: () => 0x1000n,
            refreshMappings: () => {},
        });
        expect(session?.poll()?.counters).toEqual({ health: 73 });
        for (const pack of plugin.live.packs) expect(checkCatalogue(pack.catalogue)).toEqual([]);
        /* the author's checks too: `yarn validate` and `yarn support`, as the scaffold's check runs
         * them (its README's table, its game's support README against the built code) */
        expect((await validatePlugin(out, { log: () => {}, now: roomyClock })).problems).toEqual(
            [],
        );
        const support = await checkPluginSupport({
            gamesDir: path.join(dir, 'plugin'),
            topReadmePath: path.join(dir, 'README.md'),
            builtDir: out,
            log: () => {},
            now: roomyClock,
        });
        expect(support.problems).toEqual([]);
        expect(support.entries.map(e => e.readmeRelPath)).toEqual(['plugin/README.md']);

        /* a build support can't read is the problem it reports, never a pass */
        const broken = (name: string, change: (built: string) => void) => {
            const built = path.join(dir, 'dist', name);
            fs.cpSync(out, built, { recursive: true });
            change(built);
            return built;
        };
        const cases: Array<[string, string | undefined, string[]]> = [
            ['no build: the READMEs and the table only', undefined, []],
            [
                'no manifest',
                broken('no-manifest', built => fs.rmSync(path.join(built, 'manifest.json'))),
                [expect.stringMatching(/^unreadable manifest\.json \(ENOENT/)],
            ],
            [
                'an invalid manifest',
                broken('bad-manifest', built =>
                    fs.writeFileSync(path.join(built, 'manifest.json'), '{}'),
                ),
                [expect.stringMatching(/^invalid manifest: /)],
            ],
            [
                'live.js changed after the build',
                broken('tampered', built => fs.appendFileSync(path.join(built, 'live.js'), '\n;')),
                ["live.js doesn't match its hash"],
            ],
        ];
        for (const [, builtDir, problems] of cases) {
            const result = await checkPluginSupport({
                gamesDir: path.join(dir, 'plugin'),
                topReadmePath: path.join(dir, 'README.md'),
                ...(builtDir === undefined ? {} : { builtDir }),
                log: () => {},
            });
            expect(result.problems).toEqual(problems);
            expect(result.entries).toHaveLength(builtDir === undefined ? 1 : 0);
        }
    }, 60_000);

    /* "Closing the sandbox": an old plugin's unsandboxed hooks fail the build, not vanish from it */
    it('refuses to build a plugin with an extract.ts', async () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        fs.writeFileSync(path.join(dir, 'plugin/extract.ts'), 'export default {};\n');
        const outDir = path.join(dir, 'dist/p');
        await expect(
            buildPlugin({ srcDir: path.join(dir, 'plugin'), outDir, testedWith: [], alias }),
        ).rejects.toThrow(/extract\.ts is no longer part of the plugin contract/);
        expect(fs.existsSync(outDir)).toBe(false);
    });

    it.each(['build-gameslate-plugin', 'verify-gameslate-plugin'])(
        'gives every new plugin repo the agent skill %s',
        name => {
            const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
            const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
            initPlugin({ ...opts, dir, id: 'p' });
            const skill = path.join(dir, `.claude/skills/${name}/SKILL.md`);
            expect(fs.readFileSync(skill, 'utf8')).toMatch(
                new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`),
            );
        },
    );

    it.each(['tracked-documents', 'decomp-search'])(
        "gives every new plugin repo the core's %s test, unchanged",
        name => {
            const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
            const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
            initPlugin({ ...opts, dir, id: 'p' });
            expect(fs.readFileSync(path.join(dir, `plugin/${name}.test.ts`), 'utf8')).toBe(
                fs.readFileSync(path.join(ROOT, `tests/${name}.test.ts`), 'utf8'),
            );
        },
    );

    /* a commit can only follow a check that exited 0, in plugin repos as in the core */
    it.each([
        ['tools/check-and-commit.mjs', 'tools/check-and-commit.mjs'],
        ['tools/check-and-commit.d.mts', 'tools/check-and-commit.d.mts'],
        ['plugin/check-and-commit.test.ts', 'tests/check-and-commit.test.ts'],
        /* and may run that check on the gaming PC (`--remote`, docs/specs/remote-check.md) */
        ['tools/remote-check.mjs', 'tools/remote-check.mjs'],
        ['tools/remote-check.d.mts', 'tools/remote-check.d.mts'],
        ['plugin/remote-check.test.ts', 'tests/remote-check.test.ts'],
        /* and stops that run on the PC when the check here is stopped (REMOTE-17) */
        ['tools/remote-check-watch.mjs', 'tools/remote-check-watch.mjs'],
        ['tools/remote-check-watch.d.mts', 'tools/remote-check-watch.d.mts'],
        /* and ends a run whose laptop vanished, by a lease the watchdog renews (REMOTE-24) */
        ['tools/remote-check-lease.mjs', 'tools/remote-check-lease.mjs'],
        ['tools/remote-check-lease.d.mts', 'tools/remote-check-lease.d.mts'],
        ['plugin/remote-check-watch.test.ts', 'tests/remote-check-watch.test.ts'],
        ['tools/local-env.mjs', 'tools/local-env.mjs'],
        /* full checks wait for a quiet machine, holding the same markers as the core's */
        ['tools/wait-for-quiet.mjs', 'tools/wait-for-quiet.mjs'],
        ['tools/wait-for-quiet.d.mts', 'tools/wait-for-quiet.d.mts'],
        ['plugin/wait-for-quiet.test.ts', 'tests/wait-for-quiet.test.ts'],
        /* acceptance criteria tied to their tests, in plugin repos as in the core */
        ['tools/spec-trace.mjs', 'tools/spec-trace.mjs'],
        /* the dependency audit, in plugin repos as in the core */
        ['tools/audit-deps.mjs', 'tools/audit-deps.mjs'],
        ['tools/audit-deps.d.mts', 'tools/audit-deps.d.mts'],
        ['plugin/audit-deps.test.ts', 'tests/audit-deps.test.ts'],
        ['tools/spec-trace.d.mts', 'tools/spec-trace.d.mts'],
        ['plugin/spec-trace.test.ts', 'tests/spec-trace.test.ts'],
        /* the token check the hook and CI share (security audit 2026-12-12, L5) */
        ['tools/secret-check.sh', 'tools/secret-check.sh'],
        ['tools/secret-patterns.ere', 'tools/secret-patterns.ere'],
        ['plugin/secret-check.test.ts', 'tests/secret-check.test.ts'],
        /* commits only under identities .mailmap declares (#224) */
        ['tools/identity-check.mjs', 'tools/identity-check.mjs'],
        ['tools/identity-check.d.mts', 'tools/identity-check.d.mts'],
        ['plugin/identity-check.test.ts', 'tests/identity-check.test.ts'],
        /* actions pinned to commits, read-only tokens, Dependabot (security audit 2026-12-12, L8) */
        ['plugin/workflow-pins.test.ts', 'tests/workflow-pins.test.ts'],
        ['.github/dependabot.yml', '.github/dependabot.yml'],
    ])("gives every new plugin repo the core's %s, unchanged", (file, core) => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        expect(fs.readFileSync(path.join(dir, file), 'utf8')).toBe(
            fs.readFileSync(path.join(ROOT, core), 'utf8'),
        );
        const pkg = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
        expect(pkg).toContain('"check-and-commit": "node tools/check-and-commit.mjs"');
        /* under Yarn 1 `yarn check` runs no tests; the pin keeps CI and agents on Yarn 4 */
        expect(pkg).toMatch(/"packageManager": "yarn@4\./);
    });

    /* one commit per action across the core and every new plugin, so Dependabot's bumps line up */
    it("pins a new plugin's actions to the commits the core's workflows use", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        const pins = (workflows: string) =>
            fs
                .readdirSync(workflows)
                .flatMap(name => [
                    ...fs
                        .readFileSync(path.join(workflows, name), 'utf8')
                        .matchAll(/uses: ([\w/.-]+)@(.*)$/gm),
                ])
                .map((m): [string, string] => [m[1] ?? '', m[2] ?? '']);
        const core = new Map(pins(path.join(ROOT, '.github/workflows')));
        const plugin = pins(path.join(dir, '.github/workflows'));
        expect(plugin.length).toBeGreaterThan(0);
        for (const [action, pin] of plugin)
            expect({ action, pin }).toEqual({ action, pin: core.get(action) });
    });

    /* the build job uploads what the publish job releases: the same three files as before the split */
    it("publishes a new plugin's release from a job that installs nothing", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        const release = fs.readFileSync(path.join(dir, '.github/workflows/release.yml'), 'utf8');
        const [build = '', publish = ''] = release.split(/^ {2}publish:$/m);
        const files = ['release/p-*.zip', 'release/p-*.zip.sha256', 'release/manifest.json'];
        for (const file of files) {
            expect(build).toContain(`            ${file}\n`);
            expect(publish).toContain(file);
        }
        expect(publish).toMatch(/permissions:\n\s+contents: write/);
        expect(publish).not.toMatch(/yarn|actions\/checkout/);
    });

    it("audits a new plugin's dependencies before its CI checks or releases", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        for (const workflow of ['ci.yml', 'release.yml']) {
            const text = fs.readFileSync(path.join(dir, '.github/workflows', workflow), 'utf8');
            const audit = text.indexOf('- run: yarn audit:deps');
            expect(audit).toBeGreaterThan(text.indexOf('yarn install --immutable'));
            expect(audit).toBeLessThan(text.indexOf('- run: yarn run check'));
        }
        expect(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).toContain(
            '"audit:deps": "node tools/audit-deps.mjs"',
        );
        const today = new Date().toISOString().slice(0, 10);
        const allowlist = parseAllowlist(
            fs.readFileSync(path.join(dir, 'audit-allowlist.json'), 'utf8'),
            today,
        );
        /* a new plugin's first CI run finds none of the sdk's entries expired */
        const audit = { production: [], all: [], packages: [], allowlist, today };
        expect(decide({ ...audit, severity: 'high', devSeverity: 'critical' }).expired).toEqual([]);
    });

    it("dates the sdk's accepted advisories from the day the plugin is made", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p', today: new Date('2030-01-15T12:00:00Z') });
        const text = fs.readFileSync(path.join(dir, 'audit-allowlist.json'), 'utf8');
        const { advisories } = parseAllowlist(text, '2030-01-15');
        expect(advisories.map(e => [e.added, e.expires])).toEqual([['2030-01-15', '2030-04-15']]);
    });

    /* the sandbox has no TextDecoder; Node does, so only this scan catches it before a real job */
    it("gives every new plugin repo the scan for what the sandbox doesn't have", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        const scan = fs.readFileSync(path.join(dir, 'plugin/sandbox-globals.test.ts'), 'utf8');
        expect(scan).toContain('new Text(De|En)coder');
        expect(fs.readFileSync(path.join(dir, 'plugin/live.ts'), 'utf8')).not.toMatch(
            /new Text(De|En)coder/,
        );
    });

    it("compiles a new plugin with every strictness flag the core's own code has", () => {
        /* Why: until 2026-12-11 the template lacked six of them, and gameslate-psx (scaffolded
         * from it) shipped unused code the core's flags would have refused. */
        const options = (file: string): Record<string, unknown> =>
            z
                .object({ compilerOptions: z.record(z.string(), z.unknown()) })
                .parse(JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'))).compilerOptions;
        const core = options('tsconfig.strict.json');
        const template = options('packages/sdk/template/tsconfig.json');
        const missing = Object.entries(core).filter(([flag, value]) => template[flag] !== value);
        expect(missing).toEqual([]);
    });

    it("lints a new plugin with the core's type-safety rules, clean, in its check", () => {
        /* Why: until 2026-12-11 the template had no lint, and gameslate-psx (scaffolded from it)
         * carried `as` casts the core's rules refuse. */
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        const pkg = z
            .object({ scripts: z.record(z.string(), z.string()) })
            .parse(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')));
        expect(pkg.scripts['check:run']).toContain('yarn lint:caps');
        /* Plug'n'Play repos (gameslate-n64 among them) have no node_modules/.bin: ESLint runs
         * through its API, which resolves under PnP as under node_modules. */
        expect(fs.readFileSync(path.join(dir, 'tools/lint-caps.mjs'), 'utf8')).not.toContain(
            'node_modules/.bin',
        );
        /* the core's packages stand in for the plugin's install; only tracked files are linted */
        fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
        execFileSync('git', ['add', '.'], { cwd: dir });
        const capsBefore = fs.readFileSync(path.join(dir, 'lint-caps.json'), 'utf8');
        const out = execFileSync('node', ['tools/lint-caps.mjs'], {
            cwd: dir,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        for (const folder of ['.', 'plugin', 'tools'])
            expect(out).toMatch(
                new RegExp(`^${folder.replace('.', '\\.')} +errors +0  warnings +0 `, 'm'),
            );
        expect(fs.readFileSync(path.join(dir, 'lint-caps.json'), 'utf8')).toBe(capsBefore);
        /* the rules bite: a cast in tracked plugin code is over the 0/0 cap */
        fs.writeFileSync(
            path.join(dir, 'plugin/cast.ts'),
            'export const n = JSON.parse("1") as number;\n',
        );
        execFileSync('git', ['add', 'plugin/cast.ts'], { cwd: dir });
        expect(() =>
            execFileSync('node', ['tools/lint-caps.mjs'], { cwd: dir, stdio: 'pipe' }),
        ).toThrow(/plugin: errors \d+ > cap 0|plugin: warnings \d+ > cap 0/);
    }, 120_000);

    it('refuses a bad id or a folder that is not empty', () => {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-'));
        const opts = { name: 'x', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        expect(() => initPlugin({ ...opts, dir: path.join(base, 'a'), id: 'Bad Id' })).toThrow(
            /lower-case/,
        );
        fs.writeFileSync(path.join(base, 'file'), 'x');
        expect(() => initPlugin({ ...opts, dir: base, id: 'ok' })).toThrow(/isn't empty/);
    });
});
