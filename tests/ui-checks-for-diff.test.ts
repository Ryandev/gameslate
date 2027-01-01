import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { checksForDiff, closureOf, importsOf, opensWebkit } from '../tools/ui-checks-for-diff.mjs';
import { STANDALONE_CHECKS } from '../tools/ui-check-standalone.mjs';

const fake = (tree: Record<string, string>) => ({
    exists: (p: string) => p in tree,
    read: (p: string) => tree[p] ?? '',
});

const CHECKS = ['ui-check-a.mjs', 'ui-check-b.mjs'];
const tree = {
    'tools/ui-check-a.mjs': `import { x } from './helper.mjs';\nconst page = \`import { y } from './packages/web/src/deep.ts';\`;`,
    'tools/ui-check-b.mjs': `import { z } from './other.mjs';`,
    'tools/helper.mjs': `export * from './helper2.js';`,
    'tools/helper2.mjs': 'export const x = 1;',
    'tools/other.mjs': 'export const z = 1;',
    'packages/web/src/deep.ts': `import { q } from './deeper.js';`,
    'packages/web/src/deeper.ts': 'export const q = 1;',
    'packages/web/src/unrelated.ts': 'export const u = 1;',
};

describe('the standalone checks a diff touches (DEMO-65)', () => {
    it('DEMO-65: reads the specifiers a source names', () => {
        expect(
            importsOf(
                `import a from './a.mjs'; import './b.css'; const c = await import("../c.ts"); import d from 'pkg';`,
            ),
        ).toEqual(['./a.mjs', './b.css', '../c.ts']);
    });

    it('DEMO-65: follows imports, .js to .ts, and root-relative paths in a built page', () => {
        const files = closureOf('tools/ui-check-a.mjs', fake(tree));
        expect([...files].sort()).toEqual([
            'packages/web/src/deep.ts',
            'packages/web/src/deeper.ts',
            'tools/helper.mjs',
            'tools/helper2.mjs',
            'tools/ui-check-a.mjs',
        ]);
    });

    it.each([
        [['tools/ui-check-b.mjs'], ['ui-check-b.mjs']],
        [['tools/helper2.mjs'], ['ui-check-a.mjs']],
        [['packages/web/src/deeper.ts'], ['ui-check-a.mjs']],
        [['packages/web/src/unrelated.ts', 'README.md'], []],
        [
            ['tools/other.mjs', 'tools/helper.mjs'],
            ['ui-check-a.mjs', 'ui-check-b.mjs'],
        ],
        [[], []],
    ])('DEMO-65: %j names %j', (changed, expected) => {
        expect(checksForDiff(changed, fake(tree), CHECKS)).toEqual(expected);
    });

    it('DEMO-65: a change to the runner or the tool names every check', () => {
        expect(checksForDiff(['tools/ui-check-standalone.mjs'], fake(tree), CHECKS)).toEqual(
            CHECKS,
        );
        expect(checksForDiff(['tools/ui-checks-for-diff.mjs'], fake(tree), CHECKS)).toEqual(CHECKS);
    });

    it('DEMO-65: a listed check with no file is an error, not a skip', () => {
        expect(() => checksForDiff(['README.md'], fake({}), CHECKS)).toThrow(
            /ui-check-a.mjs is in STANDALONE_CHECKS/,
        );
    });

    it('DEMO-65: on the real tree, a check file names itself and a stranger names none', () => {
        const root = path.resolve(import.meta.dirname, '..');
        const disk = {
            exists: (p: string) =>
                fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile(),
            read: (p: string) => fs.readFileSync(path.join(root, p), 'utf8'),
        };
        expect(checksForDiff(['tools/ui-check-exit-names.mjs'], disk)).toContain(
            'ui-check-exit-names.mjs',
        );
        expect(checksForDiff(['tools/ui-check-exit-names-fixture.mjs'], disk)).toContain(
            'ui-check-exit-names.mjs',
        );
        expect(checksForDiff(['packages/web/src/map/exitTap.ts'], disk)).toContain(
            'ui-check-exit-names.mjs',
        );
        expect(checksForDiff(['docs/specs/map.md'], disk)).toEqual([]);
    });
});

describe('the CI step (DEMO-66, DEMO-67, DEMO-68)', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const tool = fs.readFileSync(path.join(root, 'tools/ui-checks-for-diff.mjs'), 'utf8');

    it('DEMO-66: a pull request step runs the tool on the diff against its base, after the web build', () => {
        expect(ci).toMatch(/if: github\.event_name == 'pull_request'/);
        expect(ci).toMatch(/node tools\/ui-checks-for-diff\.mjs "\$PR_BASE"/);
        expect(ci.indexOf('node tools/ui-checks-for-diff.mjs')).toBeGreaterThan(
            ci.indexOf('yarn build\n'),
        );
    });

    /* the step's own script, with a tool that names `listed` and a yarn that notes what it is asked */
    const installWebkit = (listed: string, exit = 0) => {
        const wf: { jobs: Record<string, { steps: { name?: string; run?: string }[] }> } =
            parse(ci);
        const script = wf.jobs.checks?.steps.find(s => s.run?.includes('--list-webkit'))?.run;
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-webkit-step-'));
        const program = (name: string, body: string) =>
            fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
        program('node', `printf '%s' "$LISTED"; exit ${exit}`);
        program('yarn', 'echo "$@" > "$ASKED"');
        const asked = path.join(bin, 'asked.txt');
        try {
            const { status } = spawnSync('bash', ['-e', '-c', script ?? 'exit 99'], {
                env: {
                    PATH: `${bin}:${process.env.PATH}`,
                    LISTED: listed,
                    ASKED: asked,
                    PR_BASE: 'base',
                },
            });
            return {
                status,
                asked: fs.existsSync(asked) ? fs.readFileSync(asked, 'utf8').trim() : null,
            };
        } finally {
            fs.rmSync(bin, { recursive: true, force: true });
        }
    };

    it('DEMO-66: WebKit and its system packages are fetched when a touched check opens it, and not otherwise', () => {
        expect(installWebkit('')).toEqual({ status: 0, asked: null });
        expect(installWebkit('ui-check-row-pins.mjs\n')).toEqual({
            status: 0,
            asked: 'playwright install --with-deps webkit',
        });
        /* a list that could not be made is a failure, not an empty list */
        expect(installWebkit('', 1)).toEqual({ status: 1, asked: null });
        expect(ci.indexOf('--list-webkit')).toBeLessThan(
            ci.indexOf('node tools/ui-checks-for-diff.mjs "$PR_BASE"'),
        );
    });

    it('DEMO-66: a check opens WebKit when it, or a file it loads, takes it from Playwright', () => {
        const web = {
            'tools/ui-check-a.mjs': "import { run } from './opens.mjs';",
            'tools/ui-check-b.mjs': "import { chromium } from 'playwright';\n/* not webkit */",
            'tools/opens.mjs': "import {\n    chromium,\n    webkit,\n} from 'playwright';",
        };
        expect(opensWebkit('ui-check-a.mjs', fake(web))).toBe(true);
        expect(opensWebkit('ui-check-b.mjs', fake(web))).toBe(false);
        /* and of the repo's own, every one that launches it by the shared launcher, itself or
         * through ui-check-scene.mjs's inEachEngine, no other */
        const disk = {
            exists: (p: string) =>
                fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile(),
            read: (p: string) => fs.readFileSync(path.join(root, p), 'utf8'),
        };
        const launching = STANDALONE_CHECKS.filter(c =>
            /\b(?:webkit|inEachEngine)\b/.test(disk.read(`tools/${c}`)),
        );
        expect(launching.length).toBeGreaterThan(0);
        expect(STANDALONE_CHECKS.filter(c => opensWebkit(c, disk))).toEqual(launching);
    });

    it('DEMO-67: the tool runs through the demo runner and exits 1 on a failure', () => {
        expect(tool).toMatch(/runStandaloneChecks\(checks\)/);
        expect(tool).toMatch(/failures\.length === 0 \? 0 : 1/);
    });

    it('DEMO-68: the tool takes its list from STANDALONE_CHECKS, which lists every self-running check', () => {
        expect(tool).toMatch(/checks = STANDALONE_CHECKS/);
        expect(STANDALONE_CHECKS.length).toBeGreaterThan(20);
    });
});
