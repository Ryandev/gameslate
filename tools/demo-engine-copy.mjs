/**
 * The engine step of the demo build (tools/build-demo.mjs): puts the engine into the site's folder
 * from two places that are not equally trusted (docs/specs/demo-page.md, DEMO-04, DEMO-42).
 *
 * From this checkout: the frame's own files (index.html with its policy, shell.js, shell.css) and
 * the build's scripts and patch offered as source. From the engine job's folder only what a hash
 * in the checkout names: the wasm and the JS glue (PINNED), engine.json whole (PINNED), and the
 * source files only the job has (SOURCE-PINNED). Anything else in the job's folder is refused
 * (an `.html` there would be served on the shared origin), and so is anything that is not a plain
 * file (a link would be followed out of the folder).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/* the files the job's source/ folder holds that this checkout has too (build.sh copies them): taken
 * from here, never from the job */
export const CHECKOUT_SOURCE = [
    'gameslate.patch',
    'build.sh',
    'ci-build.sh',
    'build-twice.sh',
    'PINNED',
    'SOURCE-PINNED',
    'shell.template',
    'shell.js',
    'shell.css',
];
const JOB_TOP = ['websockets-doom.wasm', 'websockets-doom.js', 'engine.json'];
/* what build.sh also leaves at the top of the job's folder, which is never read from it */
const JOB_TOP_IGNORED = ['index.html', 'shell.js', 'shell.css', 'source'];

const MAX_BYTES = 256 * 1024 * 1024;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** `key=value` lines of a PINNED file */
export function parsePinned(text) {
    return Object.fromEntries(
        text
            .split('\n')
            .filter(line => !line.startsWith('#'))
            .map(line => line.split('='))
            .filter(parts => parts.length === 2),
    );
}

/** `<sha256>  <path>` lines of a SOURCE-PINNED file, as `{ path: sha256 }` */
export function parseManifest(text) {
    const entries = Object.create(null);
    for (const line of text.split('\n')) {
        if (line.trim() === '' || line.startsWith('#')) continue;
        const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
        if (!m || m[2].split('/').some(part => part === '..' || part === ''))
            throw new Error(`SOURCE-PINNED has a line that is not "<sha256>  <path>": ${line}`);
        entries[m[2]] = m[1];
    }
    return entries;
}

/** a regular file's bytes; a link, a folder or a missing file throws */
function readPlain(file) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) throw new Error(`${file} is not a plain file`);
    if (stat.size > MAX_BYTES) throw new Error(`${file} is larger than ${MAX_BYTES} bytes`);
    return fs.readFileSync(file);
}

/** the bytes the pin is of: a .tar.gz is held by what it holds, gunzipped */
const pinnedBytes = (name, bytes) =>
    name.endsWith('.tar.gz') ? zlib.gunzipSync(bytes, { maxOutputLength: MAX_BYTES }) : bytes;

/** the bytes to serve: a .tar.gz is made again from what was checked, so nothing the job added
 * (bytes after the archive, a header's name or comment) is served */
const servedBytes = (name, bytes) =>
    name.endsWith('.tar.gz') ? zlib.gzipSync(pinnedBytes(name, bytes), { level: 9 }) : bytes;

function expectHash(what, name, bytes, want) {
    const got = sha256(pinnedBytes(name, bytes));
    if (!want || got !== want) {
        throw new Error(`${what} ${name} is ${got}; the pin has ${want ?? 'none'}`);
    }
}

/** every plain file under `dir`, as a path relative to it; anything else throws */
function listPlain(dir, rel = '') {
    const names = [];
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const at = rel === '' ? entry.name : `${rel}/${entry.name}`;
        if (entry.isDirectory()) names.push(...listPlain(dir, at));
        else if (entry.isFile()) names.push(at);
        else throw new Error(`${path.join(dir, at)} is not a plain file`);
    }
    return names;
}

/**
 * @param {{ jobDir: string, engineSrc: string, to: string }} where `jobDir` is the engine job's
 *   `engine` folder, `engineSrc` this checkout's tools/demo-engine, `to` the site's engine folder
 */
export function copyEngine({ jobDir, engineSrc, to }) {
    const read = name => fs.readFileSync(path.join(engineSrc, name), 'utf8');
    const pinned = parsePinned(read('PINNED'));
    const manifest = parseManifest(read('SOURCE-PINNED'));

    const top = fs.readdirSync(jobDir);
    for (const name of top) {
        if (!JOB_TOP.includes(name) && !JOB_TOP_IGNORED.includes(name)) {
            throw new Error(`the engine job's folder holds ${name}, which the build does not make`);
        }
    }
    const fromJob = name => readPlain(path.join(jobDir, name));
    const wasm = fromJob('websockets-doom.wasm');
    const js = fromJob('websockets-doom.js');
    const info = fromJob('engine.json');
    expectHash('the engine', 'websockets-doom.wasm', wasm, pinned.wasm_sha256);
    expectHash('the engine', 'websockets-doom.js', js, pinned.js_sha256);
    /* its symbols steer the plugin's reads: the whole file is pinned, not just its two hashes */
    expectHash('the engine', 'engine.json', info, pinned.engine_json_sha256);

    const jobSource = path.join(jobDir, 'source');
    if (!fs.lstatSync(jobSource, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error(`${jobSource} is not a folder`);
    }
    const files = listPlain(jobSource);
    for (const name of files) {
        if (!Object.hasOwn(manifest, name) && !CHECKOUT_SOURCE.includes(name)) {
            throw new Error(
                `the engine job's source/ holds ${name}, which SOURCE-PINNED does not name`,
            );
        }
    }
    const sourceFiles = {};
    for (const [name, want] of Object.entries(manifest)) {
        const bytes = fromJob(path.join('source', name));
        expectHash('the engine source', name, bytes, want);
        sourceFiles[name] = servedBytes(name, bytes);
    }

    fs.mkdirSync(path.join(to, 'source/licences'), { recursive: true });
    fs.writeFileSync(path.join(to, 'websockets-doom.wasm'), wasm);
    fs.writeFileSync(path.join(to, 'websockets-doom.js'), js);
    fs.writeFileSync(path.join(to, 'engine.json'), info);
    for (const [name, bytes] of Object.entries(sourceFiles)) {
        fs.mkdirSync(path.dirname(path.join(to, 'source', name)), { recursive: true });
        fs.writeFileSync(path.join(to, 'source', name), bytes);
    }
    for (const name of CHECKOUT_SOURCE) {
        fs.copyFileSync(path.join(engineSrc, name), path.join(to, 'source', name));
    }
    fs.copyFileSync(path.join(engineSrc, 'shell.template'), path.join(to, 'index.html'));
    for (const name of ['shell.js', 'shell.css']) {
        fs.copyFileSync(path.join(engineSrc, name), path.join(to, name));
    }
}

/**
 * The plugin's source archive, offered beside the engine's: the one the plugin job made for the
 * pinned commit, by the pin of what it holds. Any other archive in its folder is not copied.
 * @param {{ pluginDir: string, commit: string, pinnedText: string, sourceDir: string }} where
 */
export function copyPluginSource({ pluginDir, commit, pinnedText, sourceDir }) {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('the plugin commit is not a full sha');
    const name = `idtech1-plugin-source-${commit}.tar.gz`;
    const bytes = readPlain(path.join(pluginDir, name));
    expectHash('the plugin source', name, bytes, parsePinned(pinnedText).source_tar_sha256);
    fs.writeFileSync(path.join(sourceDir, name), servedBytes(name, bytes));
}
