#!/usr/bin/env node
/*
 * `yarn run check`, then `git commit` of only the named paths, in one process, so a commit can
 * only follow a check that exited 0. Why: shell chains let a commit follow something other than
 * the check (a `;` after `echo "exit $?"` on 2026-12-01; a commit chained after `cat`, and in
 * mabelguide-n64 after a `;`, on 2026-12-06 while the check had died with 129). Naming the paths
 * keeps other agents' staged work out of the commit. `run check`, not `check`: under Yarn 1
 * `yarn check` is a lockfile check that runs no tests.
 *
 * Children get no stdin: from a background shell, a SIGHUP reached the check through it and
 * killed it with 129 twice on 2026-12-06, while the same check with `< /dev/null` passed.
 *
 * The commit tells the pre-commit hook which tree was checked (CHECKED_TREE_ENV, read before the
 * check), so a hook that runs the full check can skip it for exactly that tree
 * (`check-and-commit --tree-checked`); a file changed during the check changes the tree, and the
 * hook runs.
 *
 * The same file is the core's `tools/check-and-commit.mjs` and the plugin template's; the
 * template test fails when they differ.
 *
 * With `--remote` (or MABEL_CHECK_REMOTE=1) the check runs on the gaming PC instead
 * (`remote-check.mjs`; `docs/specs/remote-check.md` (in the core repo)): the tree about to be committed is pushed
 * there and checked, and the commit is made here as before, only on its exit 0.
 *
 *   yarn check-and-commit [--remote] -m "type(scope): description" <path>...
 *   node tools/check-and-commit.mjs --tree-checked   # in a pre-commit hook: exit 0 = skip
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    checkMessageTrailers,
    checkPendingIdentity,
    describeProblem,
    readDeclared,
} from './identity-check.mjs';
import { REMOTE_ENV, remoteCheckFromEnv } from './remote-check.mjs';
import { outerGraceMs, runGrouped } from './wait-for-quiet.mjs';
import { startGuard } from './worker-guard.mjs';

export const CHECKED_TREE_ENV = 'MABEL_CHECKED_TREE';
/*
 * The paths about to be committed, one per line, for the check: a lint that reads only tracked
 * files lints the new ones among them too. Why: on 2026-12-12 a new file in mabelguide-shipofharkinian
 * was committed with a lint error, because the check hadn't linted it yet.
 */
export const COMMIT_PATHS_ENV = 'MABEL_COMMIT_PATHS';

export const REMOTE_FLAG = '--remote';
/*
 * Set on the process that does the work, under the one that only passes stops on (COMMIT-06), to
 * the supervisor's pid. Every descendant inherits it, so a process is the worker only when its
 * own parent is that pid: a check-and-commit started inside a check supervises for itself.
 */
export const WORKER_ENV = 'MABEL_CHECK_AND_COMMIT_WORKER';

/** Whether this process is the worker its supervisor started: WORKER_ENV names its parent. */
export function isWorker(env, ppid = process.ppid) {
    const raw = env[WORKER_ENV];
    return raw !== undefined && /^\d+$/.test(raw) && Number(raw) === ppid;
}

/**
 * Whether this process only supervises: a local run does, so that a stop reaches the check and
 * all it started (COMMIT-06); the work needs a blocking spawn, which can't catch a signal. A
 * remote check is left as it was (COMMIT-07), and so is the worker itself, and so is Windows,
 * which has no groups to stop (COMMIT-06).
 */
export function shouldSupervise(parsed, env, platform = process.platform, ppid = process.ppid) {
    if (typeof parsed === 'string' || platform === 'win32') return false;
    return !parsed.remote && env[REMOTE_ENV] !== '1' && !isWorker(env, ppid);
}

/** Parses `[--remote] -m <message> <path>...`; the problem as a string. */
export function parseArgs(argv) {
    const paths = [];
    let message;
    let remote = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === REMOTE_FLAG) remote = true;
        else if (arg === '-m') {
            message = argv[++i];
            if (!message) return 'usage: check-and-commit -m "<message>" <path>...';
        } else paths.push(arg);
    }
    if (!message) return 'a commit message is required: -m "<message>"';
    if (!paths.length) return 'name the paths to commit: never the whole tree in a shared repo';
    /*
     * zsh passes an unquoted `$var` holding two paths on two lines as one word; the check would
     * run in full and `git commit` then fail on the pathspec (2026-12-22, six plugin repos, #207)
     */
    const split = paths.find(path => /[\r\n]/.test(path));
    if (split !== undefined)
        return (
            `a path argument holds a newline (${JSON.stringify(split)}): the shell passed several ` +
            'paths as one word. Pass them literally, or through `xargs -a <file>`'
        );
    return { message, paths, remote };
}

/**
 * The message for the first of `paths` that `known` doesn't know, else undefined. A path no
 * file answers to would run the whole check and then fail `git commit` on its pathspec (#207).
 */
export function unknownPathProblem(paths, known) {
    const missing = paths.find(path => !known(path));
    if (missing === undefined) return undefined;
    return `${JSON.stringify(missing)} names no file in the working tree, the index or HEAD: nothing checked, nothing committed`;
}

/**
 * The message for the first of `paths` that `ignored` says git would refuse to add, else
 * undefined: such a file passes the working-tree check, then fails late at `git add` (#207).
 */
export function ignoredPathProblem(paths, ignored) {
    const found = paths.find(ignored);
    if (found === undefined) return undefined;
    return `${JSON.stringify(found)} is ignored by git and not tracked, so git would not add it: nothing checked, nothing committed`;
}

/**
 * Whether `path` is git-ignored and in neither the index nor HEAD (a tracked file that is also
 * ignored still commits).
 */
export function isUntrackedIgnored(path, spawn) {
    if (gitKnowsPath(path, spawn)) return false;
    return exitStatus(spawn('git', ['check-ignore', '-q', '--', path], { stdio: 'ignore' })) === 0;
}

/**
 * Whether git knows `path` (relative to the current folder): in the index, or in HEAD, which a
 * file deleted and staged is still in. The caller tries the working tree first.
 */
export function gitKnowsPath(path, spawn) {
    const git = args => exitStatus(spawn('git', args, { stdio: 'ignore' })) === 0;
    return (
        git(['ls-files', '--error-unmatch', '--', path]) ||
        git(['cat-file', '-e', `HEAD:./${path}`])
    );
}

/**
 * The check in this folder: `yarn run check`, told the paths. A check is called with
 * `{ paths, tree, head }` (the tree about to be committed, on HEAD as read before the check) and
 * returns `{ passed: true }` or `{ passed: false, reason }`.
 */
export function localCheck(run) {
    return ({ paths }) => {
        const status = run('yarn', ['run', 'check'], { [COMMIT_PATHS_ENV]: paths.join('\n') });
        if (status === 0) return { passed: true };
        return { passed: false, reason: `yarn run check exited ${status}: nothing committed` };
    };
}

/**
 * Runs the check, then commits `paths`; `run` returns a command's exit status, `git.readTree` the
 * tree the commit will have on `base` (a commit; HEAD as it is now when omitted), undefined when
 * it can't tell: then the hook runs in full. `git.readHead` is HEAD's commit (undefined before
 * the first), `onDisk` whether a path is in the working tree. `commit.check` is
 * `localCheck(run)` unless given (`remoteCheck`, which checks the very tree read here, on the
 * gaming PC).
 */
export function checkAndCommit({ message, paths, check }, run, git, onDisk) {
    const { readTree, readHead } = git;
    const head = readHead();
    /* on the commit read, so a commit landing between the two reads can't skew the comparison */
    const tree = readTree(paths, head);
    const verdict = (check ?? localCheck(run))({ paths, tree, head });
    if (!verdict.passed) return { committed: false, reason: verdict.reason };
    if (tree !== undefined && readTree(paths) !== tree)
        return { committed: false, reason: whatChanged(paths, tree, head, git) };
    /*
     * New files need adding; a deleted one can't be (git add fails on a removal already staged,
     * 2026-12-07), and `git commit -- <path>` records its removal from HEAD anyway
     */
    const present = paths.filter(onDisk);
    const add = present.length ? run('git', ['add', '--', ...present]) : 0;
    if (add !== 0) return { committed: false, reason: `git add exited ${add}: nothing committed` };
    /* paths after `--` commit only those paths, whatever else is staged */
    const env = tree ? { [CHECKED_TREE_ENV]: tree } : {};
    const commit = run('git', ['commit', '-m', message, '--', ...paths], env);
    if (commit !== 0) return { committed: false, reason: `git commit exited ${commit}` };
    return { committed: true };
}

/* with no HEAD to compare (none yet, or git failed), the two causes can't be told apart */
export const UNTOLD_CHANGE =
    "the tree to commit changed during the check, and with no HEAD read on both sides it can't " +
    'tell whether the named files or HEAD moved: nothing committed';

/*
 * Why the tree to commit isn't the one checked. A file edited while the check ran would go in
 * unchecked: the core's hook doesn't run the check again (2026-12-15, 9165325 took an edit made
 * during its check). When only HEAD moved (another agent committed during the check), the named
 * files are as checked, but committing them on the new HEAD makes a tree no check saw: commits
 * that leave the named paths alone can still break them (a renamed export they import). So it
 * refuses that too, and says so plainly rather than blaming the files (2026-12-17).
 */
function whatChanged(paths, tree, head, { readTree, readHead }) {
    const now = readHead();
    if (head === undefined || now === undefined) return UNTOLD_CHANGE;
    if (now !== head && readTree(paths, head) === tree)
        return (
            `HEAD moved during the check (${head.slice(0, 8)} to ${now.slice(0, 8)}), ` +
            'by commits made elsewhere; the named files are unchanged, but the commit would ' +
            'join them to a tree the check never saw: nothing committed. Run it again to check ' +
            'them on the new HEAD.'
        );
    return 'the named files changed during the check: nothing committed';
}

/** A child's exit status; one ended by a signal (status null) or never started is a failure. */
export function exitStatus({ status, error }) {
    if (error || status === null) return 1;
    return status;
}

/**
 * `run` over `spawn` (spawnSync's shape): no stdin, output inherited, `env` added. A checked tree
 * inherited from our own environment never reaches a child: only one this run read is passed on.
 * Nor does MABEL_CHECK_REMOTE.
 */
export function inheritedRunner(spawn) {
    return (cmd, args, env = {}) => {
        const childEnv = { ...process.env };
        delete childEnv[CHECKED_TREE_ENV];
        /*
         * nor the switch to check remotely: the check's own tests start this tool in temporary
         * repos, which would then push to the PC (the correctness review, 2026-12-23)
         */
        delete childEnv[REMOTE_ENV];
        /* nor that we are the worker: a tool the check starts supervises for itself */
        delete childEnv[WORKER_ENV];
        return exitStatus(
            spawn(cmd, args, {
                stdio: ['ignore', 'inherit', 'inherit'],
                env: { ...childEnv, ...env },
            }),
        );
    };
}

/** HEAD's commit id; undefined before the first commit or when git fails. */
export function readHead(spawn) {
    const head = spawn('git', ['rev-parse', '--verify', '-q', 'HEAD'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
    });
    return exitStatus(head) === 0 ? String(head.stdout).trim() : undefined;
}

/**
 * The tree `git commit -- <paths>` would make on `base` (HEAD as it is now when omitted; none
 * before the first commit): the base plus the paths as they are on disk, built in a throwaway
 * index so the real one is untouched. Undefined when any step fails.
 */
export function readCommitTree(paths, spawn, base) {
    const dir = mkdtempSync(join(tmpdir(), 'check-and-commit-'));
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
    const git = args =>
        spawn('git', args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env });
    try {
        /* a repository's first commit has no HEAD: it starts from the empty tree */
        const hasHead =
            base !== undefined || exitStatus(git(['rev-parse', '--verify', '-q', 'HEAD'])) === 0;
        const from = hasHead ? [base ?? 'HEAD'] : ['--empty'];
        for (const args of [
            ['read-tree', ...from],
            ['add', '--', ...paths],
        ])
            if (exitStatus(git(args)) !== 0) return undefined;
        const written = git(['write-tree']);
        return exitStatus(written) === 0 ? written.stdout.trim() : undefined;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const TREE_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** Whether the hook may skip its check: only for the very tree check-and-commit checked. */
export function treeWasChecked(checkedTree, ownTree) {
    return typeof checkedTree === 'string' && TREE_ID.test(checkedTree) && checkedTree === ownTree;
}

/** The hook's decision; `readOwnTree` runs only when a checked tree was handed over. */
export function hookMaySkip(checkedTree, readOwnTree) {
    if (!checkedTree) return false;
    return treeWasChecked(checkedTree, readOwnTree());
}

/** The hook's own tree (with git's commit index, GIT_INDEX_FILE); undefined when git fails. */
function readHookTree() {
    const written = spawnSync('git', ['write-tree'], {
        stdio: ['ignore', 'pipe', 'inherit'],
        encoding: 'utf8',
    });
    return exitStatus(written) === 0 ? written.stdout.trim() : undefined;
}

/**
 * Why the commit would be made under an identity `.mailmap` doesn't declare (the author, the
 * committer, or a Co-Authored-By line of `message`), or undefined: refused before the check runs
 * (IDENT-06). A local terminal, so the identity is named.
 */
export function identityProblem(message, spawn) {
    let declared;
    try {
        declared = readDeclared();
    } catch (error) {
        /* Reported: the caller prints it and exits 2 with nothing committed */
        return `identity check: ${error.message}, so nothing could be checked.`;
    }
    const pending = checkPendingIdentity(declared, spawn);
    if (pending.kind === 'failed') return `identity check: ${pending.reason}`;
    const problems = [...pending.problems, ...checkMessageTrailers(message, declared)];
    if (problems.length === 0) return undefined;
    return [
        ...problems.map(problem => describeProblem(problem, true)),
        'identity check: set user.name and user.email (git config) to a declared identity: nothing committed.',
    ].join('\n');
}

async function main(argv) {
    if (argv[0] === '--tree-checked') {
        const skip = hookMaySkip(process.env[CHECKED_TREE_ENV], readHookTree);
        if (skip) console.error('pre-commit: check-and-commit checked this tree; not again');
        process.exit(skip ? 0 : 1);
    }
    const parsed = parseArgs(argv);
    if (typeof parsed === 'string') {
        console.error(parsed);
        process.exit(2);
    }
    if (shouldSupervise(parsed, process.env))
        process.exit(
            await runGrouped([process.execPath, fileURLToPath(import.meta.url), ...argv], {
                env: { [WORKER_ENV]: String(process.pid) },
                /* the check's own tool escalates first (COMMIT-09) */
                graceMs: outerGraceMs(),
                /* its worker group holds wait-for-quiet, which must escalate on its own second stop */
                forwardSecondStop: true,
            }),
        );
    /* the worker's blocking spawn can't see its supervisor die by SIGKILL: a guard does (COMMIT-11) */
    if (isWorker(process.env, process.ppid)) startGuard(process.ppid);
    const unknown = unknownPathProblem(
        parsed.paths,
        path => existsSync(path) || gitKnowsPath(path, spawnSync),
    );
    if (unknown !== undefined) {
        console.error(unknown);
        process.exit(2);
    }
    const ignored = ignoredPathProblem(parsed.paths, path => isUntrackedIgnored(path, spawnSync));
    if (ignored !== undefined) {
        console.error(ignored);
        process.exit(2);
    }
    const identity = identityProblem(parsed.message, spawnSync);
    if (identity !== undefined) {
        console.error(identity);
        process.exit(2);
    }
    const readTree = (paths, base) => readCommitTree(paths, spawnSync, base);
    const git = { readTree, readHead: () => readHead(spawnSync) };
    const run = inheritedRunner(spawnSync);
    const remote = parsed.remote || process.env[REMOTE_ENV] === '1';
    const check = remote ? remoteCheckFromEnv(localCheck(run)) : localCheck(run);
    const result = checkAndCommit({ ...parsed, check }, run, git, existsSync);
    if (!result.committed) {
        console.error(result.reason);
        process.exit(1);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2)).catch(e => {
        console.error(e.message ?? e);
        process.exit(1);
    });
