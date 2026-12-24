#!/usr/bin/env node
/*
 * `yarn ui:demo [--remote]`: the offline demo (ui-check-demo.mjs), here once the machine is
 * quiet (wait-for-quiet.mjs), or, with --remote or GAMESLATE_CHECK_REMOTE=1, on the gaming PC's
 * runner (remote-demo.mjs), which falls back to here when the PC can't be reached. A run over
 * some games (GAMESLATE_DEMO_GAMES) or over local plugin builds (GAMESLATE_LOCAL_PLUGINS) stays
 * here: the PC builds only the pinned releases, and its demo is the full one. So does one that
 * approves screenshots (GAMESLATE_APPROVE_BASELINES): they're written into this checkout.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeRemoteDemoStamp } from './demo-stamp.mjs';
import { freedoomExtractorCheck } from './freedoom-extractor-check.mjs';
import { LOCAL_ENV_FILE, findLocalEnv } from './local-env.mjs';
import { REMOTE_ENV } from './remote-check.mjs';
import { remoteDemoFromEnv } from './remote-demo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REMOTE_FLAG = '--remote';

/**
 * Where the demo runs: `{ where: 'here' }` or `{ where: 'pc' }`, and, when it was asked for on
 * the PC but runs here, `why`.
 */
export function demoPlace(argv, env, localEnv = name => findLocalEnv(name, env, LOCAL_ENV_FILE)) {
    const asked = argv.includes(REMOTE_FLAG) || env[REMOTE_ENV] === '1';
    if (!asked) return { where: 'here' };
    /* approving baselines writes tests/ui-baselines/ in the checkout: only a demo here can */
    if (env.GAMESLATE_APPROVE_BASELINES === '1')
        return {
            where: 'here',
            why: 'GAMESLATE_APPROVE_BASELINES approves screenshots in this checkout',
        };
    if (env.GAMESLATE_DEMO_GAMES !== undefined)
        return { where: 'here', why: 'GAMESLATE_DEMO_GAMES picks some games' };
    if (localEnv('GAMESLATE_LOCAL_PLUGINS'))
        return { where: 'here', why: 'GAMESLATE_LOCAL_PLUGINS builds plugins here' };
    return { where: 'pc' };
}

function demoHere() {
    const r = spawnSync(
        process.execPath,
        [
            path.join(ROOT, 'tools/wait-for-quiet.mjs'),
            '--',
            process.execPath,
            path.join(ROOT, 'tools/ui-check-demo.mjs'),
        ],
        { cwd: ROOT, stdio: 'inherit' },
    );
    return r.status === 0
        ? { passed: true }
        : { passed: false, reason: `the demo here exited ${r.status ?? r.signal}` };
}

async function main(argv) {
    /* git reads the checkout from here: a run from a subfolder would send another tree */
    process.chdir(ROOT);
    const place = demoPlace(argv, process.env);
    if (place.why !== undefined)
        console.error(`ui:demo: ${place.why}: running the demo here instead`);
    /* a full demo only: it is the pin's gate, and the one place the Doom extractor's check can't skip */
    if (process.env.GAMESLATE_DEMO_GAMES === undefined) {
        const extractor = await freedoomExtractorCheck(ROOT);
        if (!extractor.passed) {
            console.error(`ui:demo: ${extractor.reason}`);
            process.exit(1);
        }
    }
    const result =
        place.where === 'pc'
            ? await remoteDemoFromEnv({
                  root: ROOT,
                  outDir: path.join(ROOT, '.harness'),
                  fallback: demoHere,
                  writeStamp: hash => writeRemoteDemoStamp(ROOT, hash),
              })
            : demoHere();
    if (!result.passed) {
        console.error(`ui:demo: ${result.reason}`);
        process.exit(1);
    }
    /* done: nothing left running (a WebKit server, a relay) may keep the command waiting */
    process.exit(0);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2)).catch(e => {
        console.error(`ui:demo: ${e.message ?? e}`);
        process.exit(1);
    });
