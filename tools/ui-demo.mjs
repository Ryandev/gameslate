#!/usr/bin/env node
/*
 * `yarn ui:demo [--remote]`: the offline demo (ui-check-demo.mjs), here once the machine is
 * quiet (wait-for-quiet.mjs), or, with --remote or MABEL_CHECK_REMOTE=1, on the gaming PC's
 * runner (remote-demo.mjs), which falls back to here when the PC can't be reached. Unreleased
 * plugin builds (MABEL_LOCAL_PLUGINS) go with it (REMOTE-32). A run over some games
 * (MABEL_DEMO_GAMES) stays here: the PC's demo is the full one. So does one that approves
 * screenshots (MABEL_APPROVE_BASELINES): they're written into this checkout.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notBuiltHere, writeRemoteDemoStamp } from './demo-stamp.mjs';
import { EXTRACTOR_PLUGIN, freedoomExtractorCheck, gateDemo } from './freedoom-extractor-check.mjs';
import { LOCAL_ENV_FILE, findLocalEnv } from './local-env.mjs';
import { localPluginDirs, notInstalled, readBuild } from './local-plugins.mjs';
import { REMOTE_ENV } from './remote-check.mjs';
import { remoteDemoFromEnv } from './remote-demo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REMOTE_FLAG = '--remote';
/* here whatever MABEL_CHECK_REMOTE says: yarn verify's, over unreleased builds */
export const HERE_FLAG = '--here';

/**
 * Where the demo runs: `where` is `'here'` or `'pc'`, `localPlugins` the unreleased builds' folders
 * it runs over (none: the pins), and `why`, when it was asked for on the PC but runs here.
 */
export function demoPlace(argv, env, localEnv = name => findLocalEnv(name, env, LOCAL_ENV_FILE)) {
    const localPlugins = localPluginDirs(localEnv('MABEL_LOCAL_PLUGINS'));
    const here = why => ({ where: 'here', localPlugins, ...(why === undefined ? {} : { why }) });
    const asked = argv.includes(REMOTE_FLAG) || env[REMOTE_ENV] === '1';
    if (!asked || argv.includes(HERE_FLAG)) return here();
    /* approving baselines writes tests/ui-baselines/ in the checkout: only a demo here can */
    if (env.MABEL_APPROVE_BASELINES === '1')
        return here('MABEL_APPROVE_BASELINES approves screenshots in this checkout');
    if (env.MABEL_DEMO_GAMES !== undefined) return here('MABEL_DEMO_GAMES picks some games');
    return { where: 'pc', localPlugins };
}

/**
 * Whether the real Doom extractor's check (DEMO-57) comes first: it gates a pin, and it runs here,
 * behind the laptop's queue. A demo sent to the PC over unreleased builds gates no pin, so it
 * skips it unless the extractor's own plugin is among them.
 */
export function extractorGates({ where, localPlugins }) {
    if (where === 'here' || localPlugins.length === 0) return true;
    return localPlugins.some(dir => readBuild(dir).id === EXTRACTOR_PLUGIN);
}

/**
 * Why a run over the games `asked` names (MABEL_DEMO_GAMES) can't start: a name no built plugin
 * lists, with the ids there are. Undefined when every one is listed, or none was asked for (DEMO-83).
 */
export function unknownGames(asked, pluginsDir) {
    if (asked === undefined) return undefined;
    const known = fs
        .readdirSync(pluginsDir)
        .map(id => path.join(pluginsDir, id, 'manifest.json'))
        .filter(manifest => fs.existsSync(manifest))
        .flatMap(manifest => JSON.parse(fs.readFileSync(manifest, 'utf8')).games)
        .map(game => game.id);
    const unknown = asked.split(',').filter(game => !known.includes(game));
    if (unknown.length === 0) return undefined;
    const names = unknown.map(game => JSON.stringify(game)).join(', ');
    return `MABEL_DEMO_GAMES names ${names}, which no built plugin lists. The games there are: ${known.sort().join(', ')}`;
}

/** Asked before anything waits for the machine: why the demo can't start over those builds (`dirs`;
 * `only`, one plugin's folder alone), or undefined (DEMO-73, DEMO-83). */
export const notReady = (root, env) => (dirs, only) => {
    const plugins = path.join(root, 'dist/plugins');
    const asked = only === undefined ? dirs : dirs.filter(dir => readBuild(dir).id === only);
    return (
        notInstalled(asked, plugins) ??
        notBuiltHere(root, only) ??
        unknownGames(env.MABEL_DEMO_GAMES, plugins)
    );
};

async function gate() {
    /* a full demo only: it is the pin's gate, and the one place the Doom extractor's check can't skip */
    await gateDemo(process.env, () => freedoomExtractorCheck(ROOT));
}

/**
 * The demo where `place` says. `notBuilt(dirs, only)`: why this checkout isn't built with those
 * builds, if it isn't (`only`: that one plugin's folder, all the PC's demo needs here, for the Doom
 * extractor's check), asked before anything waits for the machine (DEMO-73); `gate()`: the Doom extractor's check; `here()`: the demo here; `remote(fallback)`: the one
 * on the PC. A demo here over builds that aren't installed here would pass for the pins: it fails.
 */
export async function runAt(place, { notBuilt, gate, here, remote, log }) {
    const onLaptop = async gated => {
        const reason = notBuilt(place.localPlugins);
        if (reason !== undefined) return { passed: false, reason };
        if (!gated) await gate();
        return here();
    };
    if (place.where === 'here') return onLaptop(false);
    const gated = extractorGates(place);
    if (gated) {
        const reason = notBuilt(place.localPlugins, EXTRACTOR_PLUGIN);
        if (reason !== undefined) return { passed: false, reason };
        await gate();
    } else
        log(
            `ui:demo: the real Doom extractor's check (DEMO-57) isn't run: none of these builds is ${EXTRACTOR_PLUGIN}`,
        );
    return remote(() => onLaptop(gated));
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
    const result = await runAt(place, {
        notBuilt: notReady(ROOT, process.env),
        gate,
        here: demoHere,
        remote: fallback =>
            remoteDemoFromEnv({
                root: ROOT,
                outDir: path.join(ROOT, '.harness'),
                localPlugins: place.localPlugins,
                fallback,
                writeStamp: hash => writeRemoteDemoStamp(ROOT, hash),
            }),
        log: line => console.error(line),
    });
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
