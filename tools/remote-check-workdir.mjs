/*
 * A remote check's folder on the gaming PC: a clone of the repo's mirror (`--shared`: it borrows
 * the mirror's objects, and its config and hooks are its own, so a check can't change what the
 * runner's git runs for the next one) with HEAD at the laptop's HEAD and the index and files at the tree it pushed, which is checked to be that tree
 * before anything runs. Its node_modules come from a cache per lockfile (copied with btrfs
 * reflinks, so a check that writes into one can't change the cache), then `yarn install
 * --immutable` puts right anything the copy left out.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The folders a run writes into, owner-only, made once when it starts. */
export function makeRunnerFolders(layout) {
    const folders = [layout.results, layout.logs, layout.runs, layout.homes, layout.tmps];
    for (const dir of [...folders, layout.sockets, layout.runsPresets, layout.pids])
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/* a mirror being made is ready in a second: one this old is a killed runner's */
export const STALE_NEW_MIRROR_MS = 10 * 60_000;

function pruneNewMirrors(mirror, wallNow) {
    const [dir, prefix] = [path.dirname(mirror), `${path.basename(mirror)}.new-`];
    for (const name of fs.readdirSync(dir).filter(n => n.startsWith(prefix))) {
        const at = mtimeOf(path.join(dir, name));
        if (at !== undefined && wallNow - at > STALE_NEW_MIRROR_MS)
            fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
}

function initBare(dir) {
    const r = spawnSync('git', ['init', '--quiet', '--bare', dir], {
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    if (r.status !== 0) throw new Error(`git init --bare ${dir} exited ${r.status ?? r.error}`);
}

/**
 * The bare mirror the laptop pushes to, made when missing: beside its place and renamed into it,
 * so two first runs at once don't write one folder (2026-12-28: the second one's init failed). A
 * half-made one already in its place (no HEAD) is finished there, which `git init` does.
 */
export function prepareMirror(layout, repo, init = initBare) {
    const mirror = layout.mirror(repo);
    fs.mkdirSync(path.dirname(mirror), { recursive: true });
    pruneNewMirrors(mirror, Date.now());
    const isMade = () => fs.existsSync(path.join(mirror, 'HEAD'));
    if (isMade()) return;
    const made = fs.mkdtempSync(`${mirror}.new-`);
    try {
        init(made);
        fs.renameSync(made, mirror);
    } catch (e) {
        fs.rmSync(made, { recursive: true, force: true });
        /* Recovered: another run made the mirror first, and that one is used */
        if (isMade()) return;
        if (e?.code !== 'ENOTEMPTY' && e?.code !== 'EEXIST') throw e;
        init(mirror);
    }
}

/* caches kept per repo, newest first: a lockfile change makes a new one */
export const KEEP_CACHES = 3;
export const RUN_REF = runId => `refs/gameslate-runs/${runId}`;
/*
 * kept after each run, so the next push finds what the mirror has: with no ref left, git sends
 * the whole history every time (the correctness review, 2026-12-23)
 */
export const LAST_BASE_REF = 'refs/gameslate/last-base';
/* a cache this recent may be being copied by another run: pruning leaves it */
export const CACHE_IN_USE_MS = 30 * 60_000;
/* the runner's git never runs a hook or an fsmonitor command a checked tree could have set */
const SAFE_GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];
const CACHE_LIST = 'node-modules.json';

/** A git command's output in `cwd`; throws, naming it, when it fails. */
function git(cwd, args, env) {
    const r = spawnSync('git', [...SAFE_GIT, ...args], {
        cwd,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (r.error || r.status !== 0)
        throw new Error(
            `git ${args.join(' ')} failed (${r.status ?? r.error}): ${r.stderr?.trim()}`,
        );
    return r.stdout.trim();
}

/* the object a revision names, or undefined when it names none (a repo with no yarn.lock) */
function findObject(cwd, rev, env) {
    const r = spawnSync('git', ['rev-parse', '--verify', '-q', rev], {
        cwd,
        env,
        encoding: 'utf8',
    });
    return r.status === 0 ? r.stdout.trim() : undefined;
}

/**
 * The folders yarn installs into (`node_modules`, at any depth outside another one) and its
 * install state, relative to `root`.
 */
export function installedPaths(root) {
    const found = [];
    const walk = rel => {
        for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
            if (!entry.isDirectory() || entry.name === '.git') continue;
            const child = path.join(rel, entry.name);
            if (entry.name === 'node_modules') found.push(child);
            else walk(child);
        }
    };
    walk('');
    if (fs.existsSync(path.join(root, '.yarn', 'install-state.gz')))
        found.push(path.join('.yarn', 'install-state.gz'));
    return found.sort();
}

/* a copy that shares the file's blocks until one side writes (btrfs), else a plain copy */
function copyTree(from, to) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const r = spawnSync('cp', ['-a', '--reflink=auto', from, to], {
        stdio: ['ignore', 'ignore', 'pipe'],
    });
    if (r.status !== 0) throw new Error(`cp ${from} failed: ${r.stderr}`);
}

/** Puts a cache's node_modules into `run`; false when there is no cache for that lockfile. */
export function restoreCache(cacheDir, run) {
    const list = path.join(cacheDir, CACHE_LIST);
    if (!fs.existsSync(list)) return false;
    for (const rel of JSON.parse(fs.readFileSync(list, 'utf8')))
        copyTree(path.join(cacheDir, 'files', rel), path.join(run, rel));
    return true;
}

/**
 * Saves `run`'s installed folders as the cache for its lockfile: built beside it and renamed
 * into place, so a half-made cache is never read; when another run saved one first, that stays.
 */
export function saveCache(cacheDir, run) {
    const tmp = `${cacheDir}.tmp-${process.pid}`;
    fs.rmSync(tmp, { recursive: true, force: true });
    const rels = installedPaths(run);
    /* made even when the install linked no node_modules (a Plug'n'Play repo): an empty list */
    fs.mkdirSync(tmp, { recursive: true });
    for (const rel of rels) copyTree(path.join(run, rel), path.join(tmp, 'files', rel));
    fs.writeFileSync(path.join(tmp, CACHE_LIST), JSON.stringify(rels));
    try {
        fs.renameSync(tmp, cacheDir);
    } catch (e) {
        /* another run saved this lockfile's cache first: keep that one, drop ours */
        if (e?.code !== 'ENOTEMPTY' && e?.code !== 'EEXIST') throw e;
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

/* a file's mtime, or undefined when another runner removed it between the listing and now */
export function mtimeOf(file) {
    try {
        return fs.statSync(file).mtimeMs;
    } catch (e) {
        /* Recovered: another runner pruned it first, so there is nothing left to judge */
        if (e?.code === 'ENOENT') return undefined;
        throw e;
    }
}

/**
 * Removes all but the newest KEEP_CACHES caches in `repoCaches`, never one used in the last
 * CACHE_IN_USE_MS (another run may be copying it). `wallNow` is the time of day, ms.
 */
export function pruneCaches(repoCaches, wallNow = Date.now()) {
    if (!fs.existsSync(repoCaches)) return;
    const caches = fs
        .readdirSync(repoCaches)
        .filter(name => !name.includes('.tmp-'))
        .map(name => ({ name, at: mtimeOf(path.join(repoCaches, name)) }))
        .filter(c => c.at !== undefined)
        .sort((a, b) => b.at - a.at);
    for (const { name, at } of caches.slice(KEEP_CACHES))
        if (wallNow - at > CACHE_IN_USE_MS)
            fs.rmSync(path.join(repoCaches, name), { recursive: true, force: true });
}

/**
 * The cache a run's dependencies come from: its lockfile and every package.json in the tree (the
 * root's and the workspaces': their install scripts ran, and their bins were linked, before the
 * cache was saved), or undefined for a repo with no lockfile.
 */
export function cacheKey(run, commit, env) {
    const lock = findObject(run, `${commit}:yarn.lock`, env);
    if (lock === undefined) return undefined;
    /* -z: a path git would quote (a tab, non-ASCII) is left as it is */
    const manifests = git(run, ['ls-tree', '-r', '-z', commit], env)
        .split('\0')
        .filter(entry => /(^|\/)package\.json$/.test(entry.split('\t')[1] ?? ''))
        .join('\n');
    const pkgs = createHash('sha256').update(manifests).digest('hex');
    return `${lock.slice(0, 20)}-${pkgs.slice(0, 20)}`;
}

export const FETCH_COMMAND = ['yarn', 'install', '--immutable', '--mode=skip-build'];
export const INSTALL_COMMAND = ['yarn', 'install', '--immutable'];

/* what yarn and the linker leave beside the tree, which a reset keeps */
const INSTALLED = ['node_modules', '.yarn', '.pnp.cjs', '.pnp.loader.mjs'];

/**
 * Puts the run's files back to the commit sent, after a check that may have written to them (a
 * formatter, a snapshot), keeping what the install left. Returns `undefined`, or why the folder
 * isn't the commit sent.
 */
export function resetWorkdir(layout, args, env) {
    const run = layout.run(args.runId);
    /*
     * The check wrote into the run's `.git`, so its config and attributes can't be read: git runs
     * on the runner's mirror, with an index of the runner's own and the run's folder as only the
     * work tree. The run's `.git` is a folder inside that work tree, left as it is. HOME and
     * XDG_CONFIG_HOME are the check's (it can write them): git would read `git/attributes` and
     * `git/ignore` there, so they point at an empty folder of the runner's own.
     */
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-reset-'));
    const empty = path.join(scratch, 'empty');
    fs.mkdirSync(empty);
    const gitEnv = {
        ...env,
        GIT_INDEX_FILE: path.join(scratch, 'index'),
        HOME: empty,
        XDG_CONFIG_HOME: empty,
    };
    const kept = [...INSTALLED, '.git'];
    const inRun = rest => ['--git-dir', layout.mirror(args.repo), '--work-tree', run, ...rest];
    try {
        git(run, inRun(['read-tree', '--reset', args.commit]), gitEnv);
        git(run, inRun(['checkout-index', '--all', '--force']), gitEnv);
        git(run, inRun(['clean', '-fdxq', ...kept.flatMap(p => ['-e', p])]), gitEnv);
        const tree = git(run, inRun(['write-tree']), gitEnv);
        /* against the index (the commit), not HEAD (the base): files changed, gone or added */
        const left = git(
            run,
            inRun([
                ...['ls-files', '--modified', '--deleted', '--others', '--exclude-standard'],
                ...kept.map(p => `--exclude=${p}`),
            ]),
            gitEnv,
        );
        if (tree !== args.tree) return `the folder holds tree ${tree}, not the ${args.tree} sent`;
        if (left !== '') return `the folder still differs from the commit sent:\n${left}`;
        return undefined;
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
    }
}

/**
 * Makes the run's folder and installs its dependencies. `step(command, { network })` runs a command
 * there in the sandbox (paused for games like the check) and resolves to `{ status }`. Resolves to `{ kind: 'ready',
 * tree }` (the tree the folder's index holds, which is `args.tree`) or `{ kind: 'failed', why }`.
 */
export async function prepareWorkdir(layout, args, { env, say, step }) {
    const mirror = layout.mirror(args.repo);
    const run = layout.run(args.runId);
    git(layout.runs, ['clone', '--quiet', '--shared', '--no-checkout', mirror, run], env);
    git(run, ['checkout', '--quiet', '--detach', args.base], env);
    /* HEAD stays at the base; the index and files move to the commit, as before a commit */
    git(run, ['read-tree', '-m', '-u', args.base, args.commit], env);
    const tree = git(run, ['write-tree'], env);
    if (tree !== args.tree)
        return { kind: 'failed', why: `the folder holds tree ${tree}, not the ${args.tree} sent` };
    const key = cacheKey(run, args.commit, env);
    const cacheDir = key && path.join(layout.cache(args.repo), key);
    const cached = cacheDir !== undefined && restoreCache(cacheDir, run);
    if (cached) fs.utimesSync(cacheDir, new Date(), new Date());
    say(
        cached
            ? 'remote check: node_modules from the cache'
            : 'remote check: no cache for this lockfile',
    );
    /* fetched with the network but no package's scripts; then built offline, scripts and all */
    const fetched = await step(FETCH_COMMAND, { network: true });
    if (fetched.status !== 0)
        return { kind: 'failed', why: `${FETCH_COMMAND.join(' ')} exited ${fetched.status}` };
    const install = await step(INSTALL_COMMAND, { network: false });
    if (install.status !== 0)
        return { kind: 'failed', why: `${INSTALL_COMMAND.join(' ')} exited ${install.status}` };
    if (cacheDir !== undefined && !cached) {
        saveCache(cacheDir, run);
        pruneCaches(layout.cache(args.repo));
    }
    return { kind: 'ready', tree };
}

/* a run's ref older than this is a laptop's that died between its push and its run */
export const STALE_RUN_REF_MS = 7 * 24 * 60 * 60_000;

/** Deletes the mirror's run refs whose commits are older than STALE_RUN_REF_MS; their names. */
export function pruneRunRefs(mirror, wallNow, env = process.env) {
    const refs = git(
        mirror,
        ['for-each-ref', '--format=%(refname) %(committerdate:unix)', 'refs/gameslate-runs/'],
        env,
    );
    const pruned = [];
    for (const line of refs.split('\n').filter(Boolean)) {
        const [ref, at] = line.split(' ');
        const ms = Number(at) * 1000;
        /* no date is no commit: a ref the laptop never pushes; said, never taken for old */
        if (at === '' || !Number.isFinite(ms))
            throw new Error(`${ref} names no commit with a date`);
        if (wallNow - ms <= STALE_RUN_REF_MS) continue;
        git(mirror, ['update-ref', '-d', ref], env);
        pruned.push(ref);
    }
    return pruned;
}

/**
 * Removes the run's folder and the ref the laptop pushed, keeping its base as LAST_BASE_REF for
 * the next push; safe to call when either is gone.
 */
export function removeWorkdir(layout, args, env = process.env) {
    const mirror = layout.mirror(args.repo);
    fs.rmSync(layout.run(args.runId), { recursive: true, force: true });
    if (findObject(mirror, `${args.base}^{commit}`, env) !== undefined)
        git(mirror, ['update-ref', LAST_BASE_REF, args.base], env);
    if (findObject(mirror, RUN_REF(args.runId), env) !== undefined)
        git(mirror, ['update-ref', '-d', RUN_REF(args.runId)], env);
}

/* cleanup that can't change the result: a failure is said, and the next run's orphan sweep
 * removes what it left */
export function cleanUp(layout, args, env, say) {
    try {
        removeWorkdir(layout, args, env);
        fs.rmSync(layout.home(args.runId), { recursive: true, force: true });
        fs.rmSync(layout.tmp(args.runId), { recursive: true, force: true });
        fs.rmSync(layout.socket(args.runId), { force: true });
        fs.rmSync(layout.runPresets(args.runId), { recursive: true, force: true });
    } catch (e) {
        /* Reported: said in the run's log; the run's result stands */
        say(`remote check: cleaning up failed (${e.message}); the next run removes what is left`);
    }
}
