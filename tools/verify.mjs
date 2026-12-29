#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLocalEnv } from './local-env.mjs';
import { localPluginDirs } from './local-plugins.mjs';
import { HERE_FLAG } from './ui-demo.mjs';
import { treeKey, writeStamp } from './verify-stamp.mjs';

/*
 * yarn verify: everything a commit or deploy must pass, in order, stopping at the first failure
 * (by exit code, never by reading output). On success it stamps the tree so
 * `yarn deploy:chimeraos` can refuse anything that wasn't verified (issue #10).
 */

/* audit:deps here and in CI, not in check: it needs the npm registry, and a commit shouldn't */
export const STEPS = ['check', 'audit:deps', 'build', 'ui:demo'];
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const key = () => treeKey(repoRoot);

/*
 * tests that run only where this machine's own files or settings are (a ROM's snapshots, a
 * decomp, a WAD, a build, the PC's address): the PC's runner has none and skips them
 */
export const LOCAL_FILE_TESTS = [
    'tests/machine-paths.test.ts',
    'tests/demo-os.test.ts',
    'packages/drive/src/n64/find-series.test.ts',
    'packages/sdk/src/host/addresses.test.ts',
    'packages/daemon/src/assets/freedoom-first-map.test.ts',
    'packages/daemon/src/assets/freedoom-all-maps.test.ts',
];

/** Each step's yarn arguments: with `--remote`, the check and the demo run on the gaming PC's
 * runner (docs/remote-check.md), and the tests it would skip run here. Over unreleased plugin builds
 * (`localPlugins`) the demo runs here all the same: what a deploy ships is dist/ here, and the PC's
 * demo is over a build of its own (REMOTE-34). */
export function stepsFor(argv, localPlugins = []) {
    const demo = localPlugins.length > 0 ? ['ui:demo', HERE_FLAG] : ['ui:demo'];
    if (!argv.includes('--remote')) return STEPS.map(step => (step === 'ui:demo' ? demo : [step]));
    return STEPS.flatMap(step => {
        if (step === 'check')
            return [
                ['node', 'tools/check-remote.mjs'],
                ['vitest', 'run', '--maxWorkers=2', ...LOCAL_FILE_TESTS],
            ];
        if (step !== 'ui:demo') return [[step]];
        return [localPlugins.length > 0 ? demo : [step, '--remote']];
    });
}

function main(argv) {
    const before = key();
    const localPlugins = localPluginDirs(findLocalEnv('GAMESLATE_LOCAL_PLUGINS'));
    if (localPlugins.length > 0)
        console.log(
            'verify: GAMESLATE_LOCAL_PLUGINS is set, so the demo runs here, over the dist/ a deploy ships, never on the PC',
        );
    for (const args of stepsFor(argv, localPlugins)) {
        const step = args.join(' ');
        console.log(`\n== yarn ${step}`);
        const { status } = spawnSync('yarn', args, { cwd: repoRoot, stdio: 'inherit' });
        if (status !== 0) {
            console.error(`\nverify FAILED at yarn ${step} (exit ${status})`);
            process.exit(1);
        }
    }
    if (key() !== before) {
        console.error('\nverify passed, but files changed while it ran: not stamped, run it again');
        process.exit(1);
    }
    writeStamp(repoRoot, before);
    console.log('\nverify passed: this tree may be deployed');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
