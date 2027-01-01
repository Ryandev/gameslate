/* global WebAssembly */
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { findSchemaUses } from './live-schemas.mjs';
import { findUnboundedCalls } from './spread-limit.mjs';
import { findTypeAssertions } from './type-assertions.mjs';
import { renderLicences } from './third-party-licences.mjs';
import { zipFolder } from './zip.mjs';
import { zodReport } from './zod-report.mjs';

export { zodReport } from './zod-report.mjs';

export { runInSandbox } from './run-in-sandbox.mjs';
export { zipEntries } from './zip.mjs';

/*
 * Builds one plugin folder (manifest.json, live.ts, optionally assets.ts) into what the Mabel
 * core loads, with a manifest carrying each code file's hash:
 *   live.js      live.ts's default export behind `exposeToHost`, for the core's QuickJS sandbox
 *   live-<id>.js a plugin by game (a `live/` folder holding `<id>.ts` for each game the manifest
 *                lists, and no live.ts) gets one file per game instead, each bundling only what
 *                its game imports, and each game's manifest entry a `live` with the file, its
 *                hash and the facts it describes (docs/specs/plugin-games.md, GAMECODE-30 to 35)
 *   assets.js    assets.ts's default export behind `exposeAssetsToHost`, for extraction jobs
 *   *.wasm       the plugin's WebAssembly modules, copied from its `wasm/` folder (built there by
 *                the plugin repo's own toolchain) and listed in the manifest's `wasm` with their
 *                hashes; the code calls them through `wasmModule('<file>.wasm')`. An invalid
 *                module fails the build; the core checks its imports when it loads the plugin.
 *   THIRD_PARTY_LICENSES.txt  the licence of every npm package the code files bundle (one
 *                without a licence file fails the build), and THIRD_PARTY_NOTICES.md copied from
 *                the plugin's repository (beside its plugin folder) when it has one
 *   LICENSE      the plugin's own licence, copied from its repository when it has one
 *   registry/    the plugin's registry data, copied as it is (the core checks it on load:
 *                src/host/plugin-registry.ts; `mabel-plugin validate` runs the same check)
 * Sandbox scripts are built for a neutral platform, so a Node API in them fails the build. No plugin
 * code runs outside the sandbox: an `extract.ts` (the old unsandboxed hooks) fails the build. A
 * call whose argument count is an array's length (`f(...xs)`, `.apply`) fails it too, unless its
 * site is marked as staying small: the sandbox refuses more than 65535 (spread-limit.mjs). So does
 * a type assertion other than `as const` (type-assertions.mjs). A game folder that neither live.ts nor
 * assets.ts imports yet is bundled the same way and thrown away, so the same faults in it fail the build
 * the day they are written, not the day the game is listed; nothing of it is in the build.
 *
 * With `release` (a folder), it also writes what a release uploads, side by side:
 *   <id>-<version>.zip          the built folder, under <id>/
 *   <id>-<version>.zip.sha256   its hash, in sha256sum's format
 *   manifest.json               the published manifest: the built one plus `bundle`, naming the
 *                               zip (relative to the URL players give for the manifest) and its sha256. A player adds
 *                               the plugin by this file's URL, and the core checks for updates there.
 */

const LIVE_FILE = 'live.js';
/* a plugin by game: `live/<gameId>.ts` in, `live-<gameId>.js` out (GAMECODE-30) */
const LIVE_GAMES_DIR = 'live';
const liveFileOfGame = id => `live-${id}.js`;
const ASSETS_FILE = 'assets.js';
const LICENCES_FILE = 'THIRD_PARTY_LICENSES.txt';
/* copied from the plugin's repository, beside its plugin folder, when it has them */
const REPO_NOTICES = ['LICENSE', 'THIRD_PARTY_NOTICES.md'];
const WASM_DIR = 'wasm';
/* the loader's limits (MAX_WASM_MODULES in src/plugin-package/manifest.ts, WASM_MAX_MODULE_BYTES in
 * src/host/wasm-host.ts; wasm-plugin.test.ts checks they agree), so a build the core would
 * refuse fails here */
export const MAX_WASM_MODULES = 4;
export const MAX_WASM_BYTES = 8 * 1024 * 1024;

/*
 * Resolves bare imports (`@mabelguide/sdk`, `earcut`) the way Node does, from the importing file's
 * folder. esbuild otherwise obeys any Yarn Plug'n'Play manifest it finds in a parent directory,
 * even one that has nothing to do with the plugin, and then refuses the plugin's own packages.
 */
const nodeResolution = {
    name: 'mabel-node-resolution',
    setup(build) {
        build.onResolve({ filter: /^[^./]/ }, args => {
            if (args.path.startsWith('node:') || !args.resolveDir) return undefined;
            try {
                const resolve = createRequire(path.join(args.resolveDir, 'noop.js')).resolve;
                return { path: resolve(args.path) };
            } catch {
                /* not resolvable this way (an alias, or an import-only package): esbuild decides */
                return undefined;
            }
        });
    },
};

const hashOf = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const SANDBOX_ENTRY = 'sandbox-entry.ts';
/* what a plugin's lists import from a game's folder */
const GAME_ENTRIES = ['pack.ts', 'source.ts', 'assets.ts', 'extractor.ts'];

/* the absolute paths of the modules an esbuild result bundled */
const inputsOf = (srcDir, result) =>
    Object.keys(result.metafile.inputs).map(input => path.resolve(srcDir, input));

/* the absolute paths of the modules that put code into the bundle (an output's inputs: a module
 * only imported for what tree shaking dropped isn't one), without the generated entry */
const contributorsOf = (srcDir, result) =>
    Object.values(result.metafile.outputs).flatMap(output =>
        Object.keys(output.inputs)
            /* by name: where the temp folder sits behind a symlink (macOS's /var), esbuild names the entry by a long relative path */
            .filter(input => path.basename(input) !== SANDBOX_ENTRY)
            .map(input => path.resolve(srcDir, input)),
    );

/* Bundles `contents`, a script in `srcDir`, as the sandbox takes it: into `outfile`, or with none only
 * to see that it would. The modules it read, and a report on each source check that failed. */
async function bundleForSandbox({ srcDir, contents, outfile, alias, live = false, label = '' }) {
    const result = await esbuild.build({
        absWorkingDir: srcDir,
        stdin: {
            contents: contents.join('\n'),
            resolveDir: srcDir,
            sourcefile: SANDBOX_ENTRY,
            loader: 'ts',
        },
        ...(outfile === undefined ? { write: false } : { outfile }),
        bundle: true,
        platform: 'neutral',
        mainFields: ['module', 'main'],
        conditions: ['import', 'default'],
        format: 'iife',
        target: 'es2022',
        alias,
        plugins: Object.keys(alias).length ? [] : [nodeResolution],
        metafile: true,
        logLevel: 'warning',
    });
    const contributors = contributorsOf(srcDir, result);
    /* every source check runs before the build fails, so one build lists everything to fix */
    /* the sdk's schemas are refused in live code only: extraction jobs have sandboxes of their own */
    const finds = live
        ? [findUnboundedCalls, findTypeAssertions, findSchemaUses]
        : [findUnboundedCalls, findTypeAssertions];
    const reports = finds
        .map(find => find(contributors, path.dirname(srcDir)))
        .filter(report => report !== undefined);
    const zod = live ? zodReport(result.metafile, { label, entry: SANDBOX_ENTRY }).line : undefined;
    return { inputs: inputsOf(srcDir, result), reports, zod };
}

/* a sandbox script: `entry`'s default export handed to the sdk's `expose` function */
async function buildSandboxed({ srcDir, entry, expose, outfile, alias, report }) {
    const contents = [
        `import plugin from './${entry}';`,
        `import { ${expose} } from '@mabelguide/sdk/plugin';`,
        `${expose}(plugin);`,
    ];
    const { inputs, reports, zod } = await bundleForSandbox({
        srcDir,
        contents,
        outfile,
        alias,
        live: expose === 'exposeToHost',
        label: path.basename(outfile),
    });
    if (reports.length) throw new Error(reports.join('\n'));
    /* no `report` given: the build says nothing */
    if (zod !== undefined) report?.(zod);
    return inputs;
}

/* Fails on a game folder the sandbox would refuse once the plugin's lists named it. `bundled`: what
 * the listed games already brought in, which was checked with them. */
async function checkUnlistedGames({ srcDir, bundled, alias }) {
    const listed = new Set(bundled);
    const problems = [];
    for (const { name } of fs
        .readdirSync(srcDir, { withFileTypes: true })
        .filter(e => e.isDirectory())) {
        const entries = GAME_ENTRIES.map(file => `${name}/${file}`).filter(
            file => fs.existsSync(path.join(srcDir, file)) && !listed.has(path.join(srcDir, file)),
        );
        if (!entries.length) continue;
        /* kept on the global, so nothing a file exports is dropped before the checks see it */
        const contents = entries.flatMap((file, i) => [
            `import * as entry${i} from './${file}';`,
            `globalThis.entry${i} = entry${i};`,
        ]);
        try {
            const { reports } = await bundleForSandbox({ srcDir, contents, alias });
            if (reports.length) problems.push(`${name}: ${reports.join('\n')}`);
        } catch (error) {
            /* a bundle esbuild refuses (a Node API, a missing file) is this game's problem, told with the others' */
            problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    if (problems.length)
        throw new Error(
            `the sandbox would refuse a game the plugin doesn't list yet:\n${problems.join('\n')}`,
        );
}

/* Copies the plugin's prebuilt WebAssembly modules into the build; their manifest entries. The
 * folder holds built modules only, so a misnamed one fails here rather than when code calls it. */
function copyWasm(srcDir, outDir, manifest) {
    const dir = path.join(srcDir, WASM_DIR);
    if (!fs.existsSync(dir)) {
        if (manifest.wasm)
            throw new Error(
                `manifest.json lists wasm, but there is no ${WASM_DIR}/ folder to build it from`,
            );
        return [];
    }
    const files = fs.readdirSync(dir).sort();
    const stray = files.find(f => !/^[A-Za-z0-9_][A-Za-z0-9_.-]*\.wasm$/.test(f));
    if (stray)
        throw new Error(
            `${WASM_DIR}/${stray}: the folder holds only built modules, named like palette.wasm`,
        );
    if (files.length > MAX_WASM_MODULES)
        throw new Error(
            `${WASM_DIR}/ holds ${files.length} modules; a plugin may bundle ${MAX_WASM_MODULES}`,
        );
    return files.map(file => {
        const bytes = fs.readFileSync(path.join(dir, file));
        if (bytes.length > MAX_WASM_BYTES)
            throw new Error(`${WASM_DIR}/${file} is over ${MAX_WASM_BYTES} bytes`);
        if (!WebAssembly.validate(bytes))
            throw new Error(`${WASM_DIR}/${file} is not a valid WebAssembly module`);
        fs.writeFileSync(path.join(outDir, file), bytes);
        return { file, sha256: createHash('sha256').update(bytes).digest('hex') };
    });
}

/**
 * Builds `srcDir` into `outDir` (replaced). `testedWith`: the core versions it was tested with.
 * `alias`: esbuild aliases for the sandbox builds (a monorepo pointing at sources). Returns the
 * built manifest. `report`: called with one line for each live file, saying whether zod is in it and
 * which import brought it (TEMPLATE-34); it does nothing by default.
 */
export async function buildPlugin({
    srcDir,
    outDir,
    testedWith,
    alias = {},
    release,
    describeGames = defaultDescribeGames,
    report,
}) {
    if (fs.existsSync(path.join(srcDir, 'extract.ts')))
        throw new Error(
            'extract.ts is no longer part of the plugin contract: no plugin code runs outside the ' +
                "sandbox. Build in assets.ts, and declare files from the web as the game's `downloads`.",
        );
    const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    /* a folder only: a plain file called live is not a plugin of games */
    const gamesDir = path.join(srcDir, LIVE_GAMES_DIR);
    const byGame = fs.existsSync(gamesDir) && fs.statSync(gamesDir).isDirectory();
    if (byGame && fs.existsSync(path.join(srcDir, 'live.ts')))
        throw new Error(
            `a plugin has live.ts or a ${LIVE_GAMES_DIR}/ folder of games, not both (GAMECODE-01)`,
        );
    const bundled = [];
    let built;
    if (byGame) {
        const games = await buildGames({ srcDir, outDir, manifest, alias, report });
        bundled.push(...games.bundled);
        built = { ...manifest, testedWith, games: games.games };
        delete built.code;
    } else {
        const live = path.join(outDir, LIVE_FILE);
        bundled.push(
            ...(await buildSandboxed({
                srcDir,
                entry: 'live.ts',
                expose: 'exposeToHost',
                outfile: live,
                alias,
                report,
            })),
        );
        built = { ...manifest, testedWith, code: { file: LIVE_FILE, sha256: hashOf(live) } };
    }
    const wasm = copyWasm(srcDir, outDir, manifest);
    if (wasm.length) built.wasm = wasm;
    else delete built.wasm;
    if (fs.existsSync(path.join(srcDir, 'assets.ts'))) {
        const out = path.join(outDir, ASSETS_FILE);
        bundled.push(
            ...(await buildSandboxed({
                srcDir,
                entry: 'assets.ts',
                expose: 'exposeAssetsToHost',
                outfile: out,
                alias,
                report,
            })),
        );
        built.assets = { file: ASSETS_FILE, sha256: hashOf(out) };
    }
    await checkUnlistedGames({ srcDir, bundled, alias });
    if (byGame) await writeFacts({ outDir, built, describeGames });
    fs.writeFileSync(
        path.join(outDir, LICENCES_FILE),
        renderLicences(`${manifest.id} ${manifest.version}: third-party licences`, bundled),
    );
    for (const name of REPO_NOTICES) {
        const from = path.join(srcDir, '..', name);
        if (fs.existsSync(from)) fs.copyFileSync(from, path.join(outDir, name));
    }
    const registry = path.join(srcDir, 'registry');
    if (fs.existsSync(registry))
        fs.cpSync(registry, path.join(outDir, 'registry'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(built, null, 4)}\n`);
    if (release) writeRelease(outDir, built, release);
    return built;
}

/* The games a plugin by game lists, each with a file of its own: one bundle per `live/<id>.ts`,
 * nothing shared between the files, since every game runs in a sandbox of its own (GAMECODE-31).
 * Each game's manifest entry gets its file and hash; the facts come once the files are there. */
async function buildGames({ srcDir, outDir, manifest, alias, report }) {
    const dir = path.join(srcDir, LIVE_GAMES_DIR);
    const files = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(e => e.isFile() && e.name.endsWith('.ts'))
        .map(e => e.name.slice(0, -'.ts'.length))
        .sort();
    const listed = (manifest.games ?? []).map(g => g.id);
    const missing = listed.filter(id => !files.includes(id));
    const stray = files.filter(id => !listed.includes(id));
    if (missing.length || stray.length)
        throw new Error(
            `${LIVE_GAMES_DIR}/ holds a file for each game the manifest lists and no other ` +
                `(GAMECODE-30): no ${LIVE_GAMES_DIR}/<id>.ts for ${missing.join(', ') || 'none'}; ` +
                `no game in the manifest for ${stray.join(', ') || 'none'}`,
        );
    const bundled = [];
    const games = [];
    for (const game of manifest.games) {
        const outfile = path.join(outDir, liveFileOfGame(game.id));
        bundled.push(
            ...(await buildSandboxed({
                srcDir,
                entry: `${LIVE_GAMES_DIR}/${game.id}.ts`,
                expose: 'exposeToHost',
                outfile,
                alias,
                report,
            })),
        );
        games.push({
            ...game,
            live: {
                file: liveFileOfGame(game.id),
                sha256: hashOf(outfile),
                sources: [],
                pinCategories: [],
            },
        });
    }
    return { bundled, games };
}

/* Runs each built game file and writes what it describes into its manifest entry (GAMECODE-34). */
async function writeFacts({ outDir, built, describeGames }) {
    const facts = await describeGames(outDir, built);
    built.games = built.games.map(game => ({
        ...game,
        live: { ...game.live, ...facts[game.id] },
    }));
}

/* The sdk's own host describes the files, and is loaded only for a plugin by game: a one-file
 * build needs nothing but esbuild. */
async function defaultDescribeGames(dir, manifest) {
    const { describeBuiltGames } = await import('../lib/host/index.js');
    return describeBuiltGames(dir, manifest);
}

/* The zip, its .sha256 and the published manifest naming both (see the top of this file). */
function writeRelease(outDir, built, releaseDir) {
    if (path.resolve(releaseDir) === path.resolve(outDir))
        throw new Error('--release needs a folder other than --out (the zip is made from --out)');
    const zipName = `${built.id}-${built.version}.zip`;
    const zip = zipFolder(outDir, built.id);
    const sha256 = createHash('sha256').update(zip).digest('hex');
    fs.mkdirSync(releaseDir, { recursive: true });
    fs.writeFileSync(path.join(releaseDir, zipName), zip);
    fs.writeFileSync(path.join(releaseDir, `${zipName}.sha256`), `${sha256}  ${zipName}\n`);
    const published = { ...built, bundle: { url: zipName, sha256 } };
    fs.writeFileSync(
        path.join(releaseDir, 'manifest.json'),
        `${JSON.stringify(published, null, 4)}\n`,
    );
}
