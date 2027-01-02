/* Runs the sdk's schema tests against the built and marked lib/ (TEMPLATE-47), in a temp folder: prepack's steps
 * (tsc with tsconfig.publish.json, then annotate-pure) into <temp>/lib, then vitest with vitest.lib.config.ts, which
 * hands the tests that lib/ in place of src/. `--unmarked` skips the marking: the guard in src/lib-turned.test.ts must
 * then fail. Plain node, run from packages/sdk: `yarn workspace @mabelguide/sdk test:lib`. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotateLib } from './annotate-pure.mjs';

const sdkDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(sdkDir, '../..');
const unmarked = process.argv.includes('--unmarked');
const passOn = process.argv.slice(2).filter(argument => argument !== '--unmarked');

/* Test files that import nothing of the sdk but its test helpers: this one bundles the guest's source with esbuild. */
const readsNoLib = new Set(['plugin/sandbox-guest-bundle.test.ts']);

/* Each test file vitest is handed must have had an import turned to lib/: one that turned none ran on the source alone. */
function checkEveryTestFileTurned(vitest, work) {
    const listed = spawnSync(
        process.execPath,
        [vitest, 'list', '--filesOnly', '--config', path.join(sdkDir, 'vitest.lib.config.ts')],
        {
            cwd: repoDir,
            encoding: 'utf8',
            env: {
                ...process.env,
                SDK_LIB: path.join(work, 'lib'),
                SDK_TURNED: path.join(work, 'turned.txt'),
            },
        },
    );
    if (listed.status !== 0) throw new Error(`vitest list failed: ${listed.stderr}`);
    const turnedBy = new Set(
        fs.readFileSync(path.join(work, 'turned.txt.by-test'), 'utf8').split('\n'),
    );
    const sourceDir = path.join(sdkDir, 'src');
    const missing = listed.stdout
        .split('\n')
        .filter(line => line.endsWith('.test.ts'))
        .map(line => path.relative(sourceDir, path.resolve(repoDir, line.trim())))
        .filter(file => !turnedBy.has(file) && !readsNoLib.has(file));
    if (missing.length > 0) {
        process.stderr.write(`test-lib: no import turned to lib/ in: ${missing.join(', ')}\n`);
        process.exitCode = 1;
    }
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-test-lib-'));
try {
    /* the repo's node_modules beside lib/, so zod resolves as it does for a plugin */
    fs.symlinkSync(path.join(repoDir, 'node_modules'), path.join(work, 'node_modules'), 'dir');
    fs.copyFileSync(path.join(sdkDir, 'package.json'), path.join(work, 'package.json'));
    const libDir = path.join(work, 'lib');
    const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
    const compiled = spawnSync(
        process.execPath,
        [tsc, '-p', path.join(sdkDir, 'tsconfig.publish.json'), '--outDir', libDir],
        { cwd: sdkDir, stdio: 'inherit' },
    );
    if (compiled.status !== 0) throw new Error('tsc failed');
    if (!unmarked) {
        const report = annotateLib(libDir);
        process.stdout.write(
            `test-lib: ${report.marked.length} calls marked in ${report.files} files\n`,
        );
    }
    const vitest = path.join(repoDir, 'node_modules', 'vitest', 'vitest.mjs');
    const run = spawnSync(
        process.execPath,
        [vitest, 'run', '--config', path.join(sdkDir, 'vitest.lib.config.ts'), ...passOn],
        {
            cwd: repoDir,
            stdio: 'inherit',
            env: { ...process.env, SDK_LIB: libDir, SDK_TURNED: path.join(work, 'turned.txt') },
        },
    );
    process.exitCode = run.status ?? 1;
    if (run.status === 0 && passOn.length === 0) checkEveryTestFileTurned(vitest, work);
} finally {
    fs.rmSync(work, { recursive: true, force: true });
}
