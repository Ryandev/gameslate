/*
 * The gaming PC's side of `yarn ui:demo --remote` (docs/remote-check.md): the core's whole demo on
 * the tree the laptop pushed, with Chromium on the PC and WebKit on the laptop, reached through a
 * socket the laptop's ssh forwards into the run (WebKit's software rendering won't start on the
 * PC: its EGL found no driver, 2026-12-23).
 *
 * The build runs offline like the check, so the plugin releases the tree pins are fetched first,
 * here, outside the sandbox: only the URLs plugins.lock.json names, each kept only when its sha256
 * is the lock's (the build checks it again), into a folder of the runner's that the sandbox sees
 * read-only. What comes back: the run's screenshots, copied out of the run by name, and the stamp
 * the demo writes when a full demo passed on the pins.
 *
 * Everything here that touches the run's folder only reads it, never through a link: the tree's
 * code wrote that folder, and a link there to the player's files would otherwise be followed by
 * this unsandboxed runner (the security review of 2026-12-23).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parsePlugins, readAll, stagePlugins } from './remote-check-plugins.mjs';
import { judgeParts } from './remote-check-resume.mjs';

/* the build, then the demo itself without the laptop's wait-for-quiet (the runner keeps the
 * PC's own count): one step, so a rerun after a pause builds again */
export const BUILD_AND_DEMO = ['sh', '-c', 'yarn run build && exec node tools/ui-check-demo.mjs'];
export const LOCK_FILE = 'plugins.lock.json';
/* where scripts/fetch-presets.mjs looks before it downloads, given to the build by the runner */
export const PRESETS_DIR_ENV = 'MABEL_PRESETS_DIR';
/* the Playwright version yarn runner:setup installed the browsers with */
export const BROWSERS_VERSION_FILE = '.playwright-version';
/* what the tree's build says it installed (demo-stamp.mjs's INSTALLED; the runner's files are
 * copied alone) */
export const INSTALLED_FILE = '.cache/presets-installed.json';
export const DEMO_STAMP = '.cache/demo-passed.json';
export const SHOTS_DIR = '.harness';
/* a screenshot the laptop is given: a plain name, a plain file, a size a page's PNG has */
export const SHOT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.png$/;
export const MAX_SHOT_BYTES = 20 * 1024 * 1024;
export const MAX_SHOTS_BYTES = 400 * 1024 * 1024;

/* a path segment, never `.` or `..`: a URL whose path climbs names another release */
const SEGMENT = String.raw`(?!\.\.?/)[A-Za-z0-9._-]+`;
const RELEASE_URL = new RegExp(
    String.raw`^https://github\.com/${SEGMENT}/${SEGMENT}/releases/download/${SEGMENT}/(?!\.\.?\.zip$)[A-Za-z0-9._-]+\.zip$`,
);
/* checked by hand, not with zod: the runner's files run on the PC with no node_modules */
const PIN_FIELDS = {
    id: /^[a-z0-9][a-z0-9-]{0,63}$/,
    version: /^\d+\.\d+\.\d+$/,
    url: RELEASE_URL,
    sha256: /^[0-9a-f]{64}$/,
};
const SHA256 = /^[0-9a-f]{64}$/;

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The pins of a lock's text, each checked (a release URL on GitHub, a sha256); throws on any other. */
export function parseLock(text) {
    const lock = JSON.parse(text);
    if (!Array.isArray(lock?.plugins)) throw new Error(`${LOCK_FILE} has no plugins list`);
    return lock.plugins.map((p, i) => {
        for (const [field, pattern] of Object.entries(PIN_FIELDS))
            if (typeof p?.[field] !== 'string' || !pattern.test(p[field]))
                throw new Error(
                    `${LOCK_FILE}: pin ${i}'s ${field} ${JSON.stringify(p?.[field])} won't be fetched`,
                );
        return { id: p.id, version: p.version, url: p.url, sha256: p.sha256 };
    });
}

/** The version of package `name` a yarn.lock resolves, or undefined when it holds none. */
export function lockedVersion(lockText, name) {
    const at = new RegExp(`^"?${name}@[^\n]*:\n {2}version: ([^\n]+)$`, 'm').exec(lockText);
    return at?.[1]?.trim();
}

/**
 * Puts each pinned release in `into` (a folder of the runner's, made fresh for the run), from the
 * runner's own cache (one file per sha256) or downloaded into it with `fetchBytes(url)`. Throws,
 * naming the pin, on a release whose sha256 isn't the lock's.
 */
export async function stagePresets({ lockText, cacheDir, into, fetchBytes, say }) {
    const plugins = parseLock(lockText);
    fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    for (const p of plugins) {
        const cached = path.join(cacheDir, `${p.sha256}.zip`);
        if (!fs.existsSync(cached) || sha256(fs.readFileSync(cached)) !== p.sha256) {
            say(`remote demo: fetching ${p.id} ${p.version}`);
            const bytes = await fetchBytes(p.url);
            const got = sha256(bytes);
            if (got !== p.sha256)
                throw new Error(`${p.id} ${p.version}: sha256 ${got}, the lock says ${p.sha256}`);
            const part = `${cached}.part-${process.pid}`;
            fs.writeFileSync(part, bytes, { mode: 0o600 });
            fs.renameSync(part, cached);
        }
    }
    fs.mkdirSync(into, { recursive: true, mode: 0o700 });
    for (const p of plugins)
        fs.copyFileSync(
            path.join(cacheDir, `${p.sha256}.zip`),
            path.join(into, `${p.id}-${p.version}.zip`),
        );
    return plugins;
}

/* a release is a few MB: a stalled download fails the run rather than hold its slot */
export const FETCH_TIMEOUT_MS = 5 * 60_000;

/** The body of a release download; throws on an HTTP failure or a stalled one. */
export async function fetchRelease(url) {
    const response = await fetch(url, {
        redirect: 'follow',
        signal: globalThis.AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

/**
 * Copies the run's screenshots into `outDir` for the laptop: the top level of `.harness/`, plain
 * files with plain PNG names, within the size limits; anything else is left and counted.
 * Returns `{ copied, skipped }`.
 */
export function collectShots(
    runDir,
    outDir,
    limits = { each: MAX_SHOT_BYTES, total: MAX_SHOTS_BYTES },
) {
    const from = path.join(runDir, SHOTS_DIR);
    fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
    const folder = lstatOrNone(from);
    /* none is a demo that died before its first screenshot */
    if (folder === undefined) return { copied: 0, skipped: 0 };
    if (!folder.isDirectory()) return { copied: 0, skipped: 1 };
    let copied = 0;
    let skipped = 0;
    let total = 0;
    for (const name of fs.readdirSync(from).sort()) {
        const bytes = SHOT_NAME.test(name)
            ? readPlainFile(path.join(from, name), limits.each)
            : undefined;
        if (bytes === undefined || total + bytes.length > limits.total) {
            skipped++;
            continue;
        }
        total += bytes.length;
        fs.writeFileSync(path.join(outDir, name), bytes, { mode: 0o600 });
        copied++;
    }
    return { copied, skipped };
}

function lstatOrNone(file) {
    try {
        return fs.lstatSync(file);
    } catch (e) {
        /* Recovered: a file that isn't there is undefined, which the caller expects */
        if (e.code === 'ENOENT') return undefined;
        throw e;
    }
}

/**
 * A file's bytes, opened without following a link (O_NOFOLLOW) or waiting on a FIFO
 * (O_NONBLOCK), when it is a plain file of at most `maxBytes`; else undefined.
 */
export function readPlainFile(file, maxBytes) {
    let fd;
    try {
        fd = fs.openSync(
            file,
            fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
        );
    } catch (e) {
        /* Recovered: a link (ELOOP) is not a file to read, and is skipped */
        if (e.code === 'ELOOP') return undefined;
        throw e;
    }
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.size > maxBytes) return undefined;
        return fs.readFileSync(fd);
    } finally {
        fs.closeSync(fd);
    }
}

/* a JSON file the run wrote in its .cache/, never through a link; undefined when there is none */
function readCacheFile(runDir, name, what, maxBytes) {
    const file = path.join(runDir, name);
    const cache = lstatOrNone(path.dirname(file));
    if (cache === undefined || lstatOrNone(file) === undefined) return undefined;
    const text = cache.isDirectory() ? readPlainFile(file, maxBytes) : undefined;
    if (text === undefined) throw new Error(`${what} ${name} isn't a plain file`);
    return JSON.parse(text.toString('utf8'));
}

/* tools/demo-progress.mjs's name for it */
export const PROGRESS_FILE = '.cache/demo-progress.json';
const MAX_PROGRESS_BYTES = 1024 * 1024;
const isText = value => typeof value === 'string';
const isTexts = value => Array.isArray(value) && value.every(isText);
const isPassed = p =>
    isText(p?.name) &&
    Number.isInteger(p.checks) &&
    Array.isArray(p.reach) &&
    p.reach.every(r => isTexts(r) && r.length === 2);
const isFailure = f => isText(f?.line) && (f.part === undefined || isText(f.part));

/** What the run's demo wrote down, checked; undefined when it had not begun (still building). */
export function readProgress(runDir) {
    const got = readCacheFile(runDir, PROGRESS_FILE, "the demo's progress", MAX_PROGRESS_BYTES);
    if (got === undefined) return undefined;
    const valid =
        isText(got?.build) &&
        SHA256.test(got.build) &&
        typeof got.rebuilt === 'boolean' &&
        isTexts(got.parts) &&
        isTexts(got.started) &&
        [got.passed, got.failed, got.setAside].every(Array.isArray) &&
        got.passed.every(isPassed) &&
        [...got.failed, ...got.setAside].every(isFailure);
    if (!valid) throw new Error(`the demo's progress ${PROGRESS_FILE} isn't in the form expected`);
    return got;
}

/** The unreleased builds the run's own build says it installed over the pins, as `{ id, version }`. */
export function readInstalledBuilds(runDir) {
    const installed = readCacheFile(runDir, INSTALLED_FILE, "the build's record", 64 * 1024);
    return Object.entries(installed?.localVersions ?? {}).map(([id, version]) => ({ id, version }));
}

/** The lock the demo recorded as passed (its stamp), or undefined when it wrote none. */
export function readDemoStamp(runDir) {
    const stamp = readCacheFile(runDir, DEMO_STAMP, "the demo's stamp", 4096);
    if (stamp === undefined) return undefined;
    const lock = stamp?.lock;
    /* a stamp there but unreadable is the demo's writer changed, not "nothing stamped" */
    if (typeof lock !== 'string' || !SHA256.test(lock))
        throw new Error(`the demo's stamp ${DEMO_STAMP} holds no lock's sha256`);
    return lock;
}

/**
 * The demo job, once the run's folder is installed: the plugin releases fetched (here, with the
 * network the sandbox lacks), any unreleased builds the laptop sent put beside them, the build,
 * the demo (`io.again`, the runner's demoOnce), then its screenshots kept for the laptop and the
 * stamp it wrote. `{ status, attempts, progress, demo, shots, builds }`: `builds` is what it really ran
 * over, `progress` what the demo wrote down of its parts (REMOTE-36).
 */
export async function runDemo(layout, args, io) {
    const run = layout.run(args.runId);
    guardForwarded(layout, args.runId);
    /* from the mirror, which the sandbox can't write, never from the run's own git */
    const mirror = (...gitArgs) =>
        spawnSync('git', ['--git-dir', layout.mirror(args.repo), ...SAFE_GIT, ...gitArgs], {
            encoding: 'utf8',
        });
    const lockText = mirror('cat-file', 'blob', `${args.commit}:${LOCK_FILE}`);
    if (lockText.status !== 0)
        throw new Error(`the tree has no ${LOCK_FILE} to build its plugins from`);
    guardPlaywright(layout, mirror('cat-file', 'blob', `${args.commit}:yarn.lock`).stdout ?? '');
    await stagePresets({
        lockText: lockText.stdout,
        cacheDir: layout.presets,
        into: layout.runPresets(args.runId),
        fetchBytes: io.fetchBytes ?? fetchRelease,
        say: io.say,
    });
    stagePlugins(layout, args);
    /* one step, build and demo together: the runner runs it once (demoOnce) */
    const attempts = await io.again(io.step, io, BUILD_AND_DEMO);
    const shots = collectShots(run, layout.shots(args.runId));
    if (shots.skipped > 0)
        io.say(`remote demo: ${shots.skipped} file(s) in .harness not sent back`);
    const last = attempts[attempts.length - 1];
    const progress = readProgress(run);
    /* the one place an exit 0 becomes a pass (remote-check-resume.mjs) */
    const notPassed = last.status === 0 ? judgeParts(args, progress) : undefined;
    if (notPassed !== undefined)
        io.say(`remote demo: it exited 0 but has not passed: ${notPassed}`);
    return {
        status: notPassed === undefined ? last.status : 1,
        attempts,
        progress,
        demo: readDemoStamp(run),
        shots: shots.copied,
        ...(args.plugins === undefined ? {} : { builds: readInstalledBuilds(run) }),
    };
}

const SAFE_GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];

/** Throws unless the laptop's ssh has forwarded its WebKit's socket to run `runId`. */
export function guardForwarded(layout, runId) {
    if (!fs.existsSync(layout.socket(runId)))
        throw new Error(
            "the laptop's WebKit isn't forwarded to this run: nothing to drive it with",
        );
}

/** Throws, naming the fix, unless the browsers were installed by the Playwright the tree locks. */
export function guardPlaywright(layout, yarnLock) {
    const wanted = lockedVersion(yarnLock, 'playwright-core');
    const file = path.join(layout.browsers, BROWSERS_VERSION_FILE);
    const installed = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : undefined;
    if (wanted !== installed)
        throw new Error(
            `the PC's browsers are Playwright ${installed}'s, the tree locks ${wanted}: run yarn runner:setup on the laptop`,
        );
}

/** The first line `stream` sends, or what it sent before it ended. */
export function firstLine(stream) {
    return new Promise((resolve, reject) => {
        let text = '';
        const done = () => {
            stream.off('data', onData);
            stream.pause();
            resolve(text.split('\n')[0]);
        };
        const onData = chunk => {
            text += chunk;
            if (text.includes('\n') || text.length > 256) done();
        };
        stream.setEncoding('utf8');
        stream.on('data', onData);
        stream.once('end', done);
        stream.once('error', reject);
    });
}

/* a demo on the pins, and one over unreleased builds: its own job, so its record is never taken
 * for the pins' demo, and a runner from before it refuses rather than demo the pins (REMOTE-34) */
export const DEMO_JOBS = ['demo', 'demo-local'];
export const isDemo = args => DEMO_JOBS.includes(args.job);

/* the path the laptop's WebKit server answers on, its token */
const WS_PATH = /^\/[0-9a-f]{32}$/;

/**
 * The laptop's WebKit endpoint path, the demo job's first line on stdin (not an argument: those
 * show in the PC's process list); the problem as a string.
 */
export function parseWsPath(line) {
    const wsPath = line.trim();
    return WS_PATH.test(wsPath)
        ? { wsPath }
        : `the WebKit endpoint ${JSON.stringify(wsPath)} is malformed`;
}

/**
 * What a demo's laptop sends on stdin: the WebKit path, and for `demo-local` the plugin builds on
 * the line after it; the problem as a string.
 */
export async function readDemoInput(job, stdin) {
    if (job === 'demo') return parseWsPath(await firstLine(stdin));
    try {
        const text = await readAll(stdin);
        const end = text.indexOf('\n');
        const read = parseWsPath(text.slice(0, Math.max(end, 0)));
        return typeof read === 'string'
            ? read
            : { ...read, plugins: parsePlugins(text.slice(end + 1)) };
    } catch (e) {
        /* Reported: the caller says it in the run's log and runs nothing */
        return e instanceof Error ? e.message : String(e);
    }
}

/** Writes run `runId`'s kept screenshots to stdout as a tar (an empty one when there are none). */
export function sendShots(layout, runId) {
    const dir = layout.shots(runId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const r = spawnSync('tar', ['-cf', '-', '-C', dir, '.'], {
        stdio: ['ignore', 'inherit', 'inherit'],
    });
    if (r.status !== 0)
        throw new Error(`tar of run ${runId}'s screenshots exited ${r.status ?? r.error}`);
}
