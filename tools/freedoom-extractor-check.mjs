/*
 * The real Doom extractor's check (DEMO-07's Freedoom test) run where it can't skip (DEMO-57, #288):
 * Freedoom is fetched by its sha256 (freedoom-wad.mjs) and the test is told it is required, so a
 * missing file or a failed fetch fails `yarn ui:demo` instead of leaving the test skipped.
 * Why: on 2026-12-23 idtech1 0.10.13 changed E1M1 and only CI, which set the file, saw it.
 */
import { spawnSync } from 'node:child_process';
import { freedoom1Wad } from './freedoom-wad.mjs';

export const EXTRACTOR_TEST = 'packages/daemon/src/assets/extract-to-store.test.ts';
export const REQUIRE_ENV = 'GAMESLATE_REQUIRE_FREEDOOM1';

/** `{ passed: true }`, or `{ passed: false, reason }`; `fetchWad` and `run` are injected by tests. */
export async function freedoomExtractorCheck(
    root,
    env = process.env,
    { fetchWad = freedoom1Wad, run = spawnSync } = {},
) {
    let wad;
    try {
        wad = await fetchWad(root, env);
    } catch (e) {
        /* Reported: the demo run fails with this reason, never a skipped test */
        return { passed: false, reason: `Freedoom could not be fetched: ${e.message ?? e}` };
    }
    const r = run('yarn', ['vitest', 'run', EXTRACTOR_TEST, '-t', 'DEMO-07|DEMO-57'], {
        cwd: root,
        stdio: 'inherit',
        env: { ...env, GAMESLATE_FREEDOOM1_WAD: wad, [REQUIRE_ENV]: '1' },
    });
    return r.status === 0
        ? { passed: true }
        : {
              passed: false,
              reason: `the real Doom extractor check exited ${r.status ?? r.signal}`,
          };
}
