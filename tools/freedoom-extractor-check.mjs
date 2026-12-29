/*
 * The real Doom extractor's check (DEMO-07's Freedoom test) run where it can't skip (DEMO-57, #288):
 * Freedoom is fetched by its sha256 (freedoom-wad.mjs) and the test is told it is required, so a
 * missing file or a failed fetch fails `yarn ui:demo` instead of leaving the test skipped.
 * Why: on 2026-12-23 idtech1 0.10.13 changed E1M1 and only CI, which set the file, saw it.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { freedoom1Wad } from './freedoom-wad.mjs';
import { findLocalEnv } from './local-env.mjs';
import { localPluginDirs, notInstalled, readBuild } from './local-plugins.mjs';

/* the plugin whose extractor that test runs, from dist/plugins here */
export const EXTRACTOR_PLUGIN = 'idtech1';
/* a file each, so they run side by side */
export const EXTRACTOR_TESTS = [
    'packages/daemon/src/assets/freedoom-first-map.test.ts',
    'packages/daemon/src/assets/freedoom-all-maps.test.ts',
];
/* DEMO-51 holds the whole run's checks (no map fails), which DEMO-07's first-map test no longer builds */
export const EXTRACTOR_FILTER = 'DEMO-07|DEMO-51|DEMO-57';
export const REQUIRE_ENV = 'GAMESLATE_REQUIRE_FREEDOOM1';
/* the unreleased build's version the test takes in place of the pin's */
export const BUILD_VERSION_ENV = 'GAMESLATE_EXTRACTOR_VERSION';

/* the extractor's own unreleased build, when GAMESLATE_LOCAL_PLUGINS names one: `{ version }` once
 * the copy here, which the test runs, is that build; `{ why }` when it isn't */
function namedBuild(root, env) {
    const value = findLocalEnv('GAMESLATE_LOCAL_PLUGINS', env, path.join(root, '.env.local'));
    const dir = localPluginDirs(value).find(d => readBuild(d).id === EXTRACTOR_PLUGIN);
    if (dir === undefined) return {};
    const why = notInstalled([dir], path.join(root, 'dist/plugins'));
    return why === undefined ? { version: readBuild(dir).version } : { why };
}

/** `{ passed: true }`, or `{ passed: false, reason }`; `fetchWad` and `run` are injected by tests. */
export async function freedoomExtractorCheck(
    root,
    env = process.env,
    { fetchWad = freedoom1Wad, run = spawnSync } = {},
) {
    const build = namedBuild(root, env);
    if (build.why !== undefined) return { passed: false, reason: build.why };
    let wad;
    try {
        wad = await fetchWad(root, env);
    } catch (e) {
        /* Reported: the demo run fails with this reason, never a skipped test */
        return { passed: false, reason: `Freedoom could not be fetched: ${e.message ?? e}` };
    }
    /* behind the same wait as the demo itself: a minute of extraction beside another full check is
       what wait-for-quiet prevents (a holder's child, as under release-plugins, neither waits nor holds) */
    const quiet = path.join(root, 'tools/wait-for-quiet.mjs');
    const r = run(
        process.execPath,
        [quiet, '--', 'yarn', 'vitest', 'run', ...EXTRACTOR_TESTS, '-t', EXTRACTOR_FILTER],
        {
            cwd: root,
            stdio: 'inherit',
            env: {
                ...env,
                GAMESLATE_FREEDOOM1_WAD: wad,
                [REQUIRE_ENV]: '1',
                ...(build.version === undefined ? {} : { [BUILD_VERSION_ENV]: build.version }),
            },
        },
    );
    return r.status === 0
        ? { passed: true }
        : {
              passed: false,
              reason: `the real Doom extractor check exited ${r.status ?? r.signal}`,
          };
}

/**
 * Whether `yarn ui:demo` may go on: a full demo (no `GAMESLATE_DEMO_GAMES`, even an empty one,
 * is a run over some games) runs `check` first and `exit(1)`s, saying why, when it fails.
 * `check` and `exit` are injected by tests.
 */
export async function gateDemo(env, check, exit = code => process.exit(code)) {
    if (env.GAMESLATE_DEMO_GAMES !== undefined) return true;
    const result = await check();
    if (result.passed) return true;
    console.error(`ui:demo: ${result.reason}`);
    exit(1);
    return false;
}
