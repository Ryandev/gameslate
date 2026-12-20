#!/usr/bin/env node
/**
 * Finishes the browser demo in packages/web/dist-demo/demo (`yarn build:demo`, after the web app's
 * demo build): demo-data.json and the notices recorded from the real daemon (tools/demo-snapshot.mjs).
 * Needs `yarn build` first. docs/specs/demo-page.md.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_INPUTS, DEMO_PLUGIN } from './demo-snapshot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo/demo');

/* the plugin's asset code: the page runs it in a Worker to build the map (DEMO-07). `yarn build`
 * fetched the released plugin, each release checked against plugins.lock.json's sha256; that
 * check does not cover a build named by `GAMESLATE_DEMO_PLUGIN_DIR`, which is the plugin job's
 * four files, checked against tools/demo-plugin/PINNED before this runs (docs/specs/demo-page.md,
 * DEMO-22). That plugin's live code reads the engine, so the app is live; without it the
 * released plugin's asset code builds the map and the page shows the recording of the game, which
 * it says. */
fs.mkdirSync(path.join(OUT, 'plugin'), { recursive: true });
const pluginDir =
    process.env.GAMESLATE_DEMO_PLUGIN_DIR ?? path.join(ROOT, `dist/plugins/${DEMO_PLUGIN}`);
fs.copyFileSync(path.join(pluginDir, 'assets.js'), path.join(OUT, 'plugin/assets.js'));
if (process.env.GAMESLATE_DEMO_PLUGIN_DIR) {
    fs.copyFileSync(path.join(pluginDir, 'live.js'), path.join(OUT, 'plugin/live.js'));
}

/* Freedoom 0.13.0 (BSD, notice below), pinned by the sha256 of its release archive, the same pin
 * the plugin's repo uses. Never committed; `GAMESLATE_FREEDOOM_ZIP` names a copy already
 * downloaded (still checked). */
const FREEDOOM_URL =
    'https://github.com/freedoom/freedoom/releases/download/v0.13.0/freedoom-0.13.0.zip';
const FREEDOOM_SHA256 = '3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59';
const zipFile = process.env.GAMESLATE_FREEDOOM_ZIP;
const zip = zipFile
    ? fs.readFileSync(zipFile)
    : Buffer.from(await (await fetch(FREEDOOM_URL)).arrayBuffer());
const zipSha = createHash('sha256').update(zip).digest('hex');
if (zipSha !== FREEDOOM_SHA256) {
    throw new Error(`the Freedoom archive's sha256 is ${zipSha}, expected ${FREEDOOM_SHA256}`);
}
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-freedoom-'));
const FREEDOOM_FOLDER = 'freedoom-0.13.0';
/* a file of the archive, by its path in it */
const fromZip = name =>
    execFileSync(
        'unzip',
        ['-p', path.join(scratch, 'freedoom.zip'), `${FREEDOOM_FOLDER}/${name}`],
        {
            maxBuffer: 64 * 1024 * 1024,
        },
    );
const CREDITS = ['CREDITS.txt', 'CREDITS-MUSIC.txt'];
const credits = {};
try {
    fs.writeFileSync(path.join(scratch, 'freedoom.zip'), zip);
    for (const input of DEMO_INPUTS) {
        fs.mkdirSync(path.dirname(path.join(OUT, input.path)), { recursive: true });
        fs.writeFileSync(path.join(OUT, input.path), fromZip(input.name));
    }
    /* the BSD notice refers to these for the contributors: served beside it */
    for (const name of CREDITS) credits[name] = fromZip(name);
} finally {
    fs.rmSync(scratch, { recursive: true, force: true });
}

/* the notices the page links (DEMO-10): Freedoom's BSD licence, the GPL-2 and the source offer */
const LICENCES = path.join(OUT, 'licences');
fs.mkdirSync(LICENCES, { recursive: true });
fs.copyFileSync(
    path.join(ROOT, 'tools/fixtures/doom-freedoom/COPYING-freedoom.txt'),
    path.join(LICENCES, 'COPYING-freedoom.txt'),
);
for (const [name, bytes] of Object.entries(credits)) {
    fs.writeFileSync(path.join(LICENCES, `freedoom-${name}`), bytes);
}
/* the plugin's code (assets.js, and live.js when there is one, served above) is MIT, and carries
 * code ported from other projects: the third-party licences and notices of the build that ships,
 * not of another release */
for (const name of ['THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_NOTICES.md']) {
    fs.copyFileSync(
        path.join(pluginDir, name),
        path.join(LICENCES, `${DEMO_PLUGIN}-plugin-${name}`),
    );
}
/* QuickJS runs the plugin's code in the page (the sandbox, built to WebAssembly by
 * quickjs-emscripten): its package's licence file carries the notices of quickjs-emscripten and of
 * QuickJS itself, which the page ships and links (DEMO-10) */
fs.copyFileSync(
    path.join(ROOT, 'node_modules/@jitl/quickjs-wasmfile-release-sync/LICENSE'),
    path.join(LICENCES, 'quickjs-emscripten-LICENSE.txt'),
);
/* served as GPL-2.0.txt and SOURCE-OFFER.txt: the repo's names carry COPYING, which the
 * tracked-documents check allows for licence texts */
const NOTICES = {
    'COPYING-gpl-2.0.txt': 'GPL-2.0.txt',
    'COPYING-engine-source-offer.txt': 'SOURCE-OFFER.txt',
};
for (const [from, to] of Object.entries(NOTICES)) {
    fs.copyFileSync(path.join(ROOT, 'tools/demo-notices', from), path.join(LICENCES, to));
}
/* the engine, when one was built (tools/demo-engine/ci-build.sh): its folder is
 * `GAMESLATE_ENGINE_DIR`. Without it the page says the engine is not part of this build.
 * What runs in the page's origin is not taken on the engine job's word: the frame's own files
 * (index.html with its policy, shell.js, shell.css) come from this checkout, and from the job
 * only the two pinned files, engine.json (its symbols steer the plugin's reads, so its two
 * hashes are checked against PINNED too) and the source offered beside them (served, not run). */
const engineDir = process.env.GAMESLATE_ENGINE_DIR;
if (engineDir) {
    const ENGINE_SRC = path.join(ROOT, 'tools/demo-engine');
    const pinned = Object.fromEntries(
        fs
            .readFileSync(path.join(ENGINE_SRC, 'PINNED'), 'utf8')
            .split('\n')
            .map(line => line.split('='))
            .filter(parts => parts.length === 2),
    );
    const fromJob = path.join(engineDir, 'engine');
    const info = JSON.parse(fs.readFileSync(path.join(fromJob, 'engine.json'), 'utf8'));
    if (info.wasmSha256 !== pinned.wasm_sha256 || info.jsSha256 !== pinned.js_sha256) {
        throw new Error('engine.json does not name the pinned build (tools/demo-engine/PINNED)');
    }
    const to = path.join(OUT, 'engine');
    fs.mkdirSync(to, { recursive: true });
    for (const name of ['websockets-doom.wasm', 'websockets-doom.js', 'engine.json']) {
        fs.copyFileSync(path.join(fromJob, name), path.join(to, name));
    }
    fs.cpSync(path.join(fromJob, 'source'), path.join(to, 'source'), { recursive: true });
    fs.copyFileSync(path.join(ENGINE_SRC, 'shell.template'), path.join(to, 'index.html'));
    for (const name of ['shell.js', 'shell.css']) {
        fs.copyFileSync(path.join(ENGINE_SRC, name), path.join(to, name));
    }
    console.log(`engine -> ${to}`);
}
/* the page's short film, when the maintainer has one: `GAMESLATE_HERO_VIDEO` names the file; with
 * none the page shows no slot (DEMO-24); the page's data says which, so the page asks for no file it
 * expects to be missing */
if (process.env.GAMESLATE_HERO_VIDEO) {
    fs.mkdirSync(path.join(OUT, 'hero'), { recursive: true });
    fs.copyFileSync(process.env.GAMESLATE_HERO_VIDEO, path.join(OUT, 'hero/hero.mp4'));
}
/* the source of the page's own code, offered beside the engine's (SOURCE-OFFER.txt): this
 * checkout at the commit it was built from, the plugin's archive when the plugin job made one,
 * and the two commits named */
const sourceDir = path.join(OUT, 'engine/source');
fs.mkdirSync(sourceDir, { recursive: true });
const git = (...args) =>
    execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
let here = 'unknown (this was not built from a git checkout)';
try {
    here = git('rev-parse', 'HEAD');
    fs.writeFileSync(
        path.join(sourceDir, `gameslate-source-${here}.tar.gz`),
        zlib.gzipSync(
            execFileSync('git', ['archive', '--format=tar', 'HEAD'], {
                cwd: ROOT,
                maxBuffer: 1 << 29,
            }),
            { level: 9 },
        ),
    );
} catch {
    console.log('no git checkout: the page names no commit of its own source');
}
const pluginCommit = fs.readFileSync(path.join(ROOT, 'tools/demo-plugin/COMMIT'), 'utf8').trim();
for (const f of fs.readdirSync(pluginDir)) {
    if (/^idtech1-plugin-source-[0-9a-f]{40}\.tar\.gz$/.test(f)) {
        fs.copyFileSync(path.join(pluginDir, f), path.join(sourceDir, f));
    }
}
fs.writeFileSync(
    path.join(sourceDir, 'SOURCE-COMMITS.txt'),
    `GameSlate (https://github.com/Ryandev/gameslate) at ${here}\nthe plugin (https://github.com/Ryandev/gameslate-idtech1) at ${pluginCommit}\n`,
);
const r = spawnSync(
    process.execPath,
    [path.join(ROOT, 'tools/demo-snapshot.mjs'), path.join(OUT, 'demo-data.json')],
    { cwd: ROOT, stdio: 'inherit' },
);
if (r.status !== 0) throw new Error('the demo snapshot failed');
/* the size of each file the page downloads, as built here (DEMO-34): the page shows each
 * download's bytes read of it. Pages sends a gzip-encoded body's compressed length, which the
 * decoded stream the page reads can't be measured against, so the page reads these instead. The
 * engine's two files are measured only when the build has an engine. */
const downloaded = [
    ...DEMO_INPUTS.map(i => i.path),
    ...fs
        .readdirSync(path.join(OUT, 'assets'))
        .filter(f => f.endsWith('.wasm'))
        .map(f => `assets/${f}`),
    ...(engineDir ? ['engine/websockets-doom.wasm', 'engine/websockets-doom.js'] : []),
];
const sizes = Object.fromEntries(downloaded.map(p => [p, fs.statSync(path.join(OUT, p)).size]));
const dataFile = path.join(OUT, 'demo-data.json');
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
fs.writeFileSync(
    dataFile,
    JSON.stringify({ ...data, sizes, ...(process.env.GAMESLATE_HERO_VIDEO ? { hero: true } : {}) }),
);
