import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { renderLicences } from './third-party-licences.mjs';
import { zipFolder } from './zip.mjs';

export { zipEntries } from './zip.mjs';

/*
 * Builds one plugin folder (manifest.json, live.ts, optionally assets.ts and extract.ts) into what
 * the GameSlate core loads, with a manifest carrying each code file's hash:
 *   live.js      live.ts's default export behind `exposeToHost`, for the core's QuickJS sandbox
 *   assets.js    assets.ts's default export behind `exposeAssetsToHost`, for extraction jobs
 *   extract.mjs  extract.ts, Node code the core runs unsandboxed (legacy hooks; avoid)
 *   THIRD_PARTY_LICENSES.txt  the licence of every npm package the code files bundle (one
 *                without a licence file fails the build), and THIRD_PARTY_NOTICES.md copied from
 *                the plugin's repository (beside its plugin folder) when it has one
 *   registry/    the plugin's registry data, copied as it is (the core checks it on load:
 *                src/host/plugin-registry.ts; `gameslate-plugin validate` runs the same check)
 * Sandbox scripts are built for a neutral platform, so a Node API in them fails the build.
 *
 * With `release` (a folder), it also writes what a release uploads, side by side:
 *   <id>-<version>.zip          the built folder, under <id>/
 *   <id>-<version>.zip.sha256   its hash, in sha256sum's format
 *   manifest.json               the published manifest: the built one plus `bundle`, naming the
 *                               zip (relative to the URL players give for the manifest) and its sha256. A player adds
 *                               the plugin by this file's URL, and the core checks for updates there.
 */

const LIVE_FILE = 'live.js';
const ASSETS_FILE = 'assets.js';
const EXTRACT_FILE = 'extract.mjs';
const LICENCES_FILE = 'THIRD_PARTY_LICENSES.txt';
const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

/*
 * Resolves bare imports (`@gameslate/sdk`, `earcut`) the way Node does, from the importing file's
 * folder. esbuild otherwise obeys any Yarn Plug'n'Play manifest it finds in a parent directory,
 * even one that has nothing to do with the plugin, and then refuses the plugin's own packages.
 */
const nodeResolution = {
    name: 'gameslate-node-resolution',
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

/* a sandbox script: `entry`'s default export handed to the sdk's `expose` function */
/* the absolute paths of the modules an esbuild result bundled */
const inputsOf = (srcDir, result) =>
    Object.keys(result.metafile.inputs).map(input => path.resolve(srcDir, input));

async function buildSandboxed({ srcDir, entry, expose, outfile, alias }) {
    const result = await esbuild.build({
        absWorkingDir: srcDir,
        stdin: {
            contents: [
                `import plugin from './${entry}';`,
                `import { ${expose} } from '@gameslate/sdk/plugin';`,
                `${expose}(plugin);`,
            ].join('\n'),
            resolveDir: srcDir,
            sourcefile: 'sandbox-entry.ts',
            loader: 'ts',
        },
        outfile,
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
    return inputsOf(srcDir, result);
}

async function buildNode(srcDir, entry, outfile, alias) {
    const result = await esbuild.build({
        absWorkingDir: srcDir,
        entryPoints: [path.join(srcDir, entry)],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node20',
        format: 'esm',
        alias,
        plugins: Object.keys(alias).length ? [] : [nodeResolution],
        banner: {
            js: [
                "import { createRequire as __gsCreateRequire } from 'node:module';",
                'const require = __gsCreateRequire(import.meta.url);',
            ].join('\n'),
        },
        metafile: true,
        logLevel: 'warning',
    });
    return inputsOf(srcDir, result);
}

/**
 * Builds `srcDir` into `outDir` (replaced). `testedWith`: the core versions it was tested with.
 * `alias` / `nodeAlias`: esbuild aliases for the sandbox and Node builds (a monorepo pointing at
 * sources). Returns the built manifest.
 */
export async function buildPlugin({
    srcDir,
    outDir,
    testedWith,
    alias = {},
    nodeAlias = alias,
    release,
}) {
    const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const live = path.join(outDir, LIVE_FILE);
    const bundled = await buildSandboxed({
        srcDir,
        entry: 'live.ts',
        expose: 'exposeToHost',
        outfile: live,
        alias,
    });
    const built = { ...manifest, testedWith, code: { file: LIVE_FILE, sha256: hashOf(live) } };
    if (fs.existsSync(path.join(srcDir, 'assets.ts'))) {
        const out = path.join(outDir, ASSETS_FILE);
        bundled.push(
            ...(await buildSandboxed({
                srcDir,
                entry: 'assets.ts',
                expose: 'exposeAssetsToHost',
                outfile: out,
                alias,
            })),
        );
        built.assets = { file: ASSETS_FILE, sha256: hashOf(out) };
    }
    if (fs.existsSync(path.join(srcDir, 'extract.ts'))) {
        const out = path.join(outDir, EXTRACT_FILE);
        bundled.push(...(await buildNode(srcDir, 'extract.ts', out, nodeAlias)));
        built.extract = { file: EXTRACT_FILE, sha256: hashOf(out) };
    }
    fs.writeFileSync(
        path.join(outDir, LICENCES_FILE),
        renderLicences(`${manifest.id} ${manifest.version}: third-party licences`, bundled),
    );
    const notices = path.join(srcDir, '..', NOTICES_FILE);
    if (fs.existsSync(notices)) fs.copyFileSync(notices, path.join(outDir, NOTICES_FILE));
    const registry = path.join(srcDir, 'registry');
    if (fs.existsSync(registry))
        fs.cpSync(registry, path.join(outDir, 'registry'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(built, null, 4)}\n`);
    if (release) writeRelease(outDir, built, release);
    return built;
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
