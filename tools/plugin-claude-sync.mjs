/*
 * Keeps each plugin repo's agent files (.claude/, and the AGENTS.md, CLAUDE.md and GEMINI.md entry
 * points) in step with the sdk template (packages/sdk/template/claude/ and the template's
 * `*.plugin.md`), where the plugin skills, rules and review lenses are refined. A repo's copy that is an
 * earlier template version is brought up to date; one that matches no template version was edited
 * in the repo, and is reported, never overwritten. Why: until 2026-12-10 the copies sat at the
 * sdk 0.4.0 template for weeks, missing the guide-writer agent and the guide's lessons, and no
 * tool said so.
 *
 *   node tools/plugin-claude-sync.mjs           report each repo's state
 *   node tools/plugin-claude-sync.mjs --write   update the out-of-date copies
 *   node tools/plugin-claude-sync.mjs --write --commit "<message>" [--trailer "<line>"]... [--skip <repo>]...
 *       also commit each changed repo's synced paths through its own check-and-commit, rebase
 *       and push, one line per repo ("pushed <sha>", "failed: <log path>", "skipped: ..."). A repo
 *       whose synced paths hold uncommitted edits is skipped before anything is written. Why: on
 *       2026-12-21 a hand-written shell loop did this and zsh's unquoted `$files` stayed one word
 *       (#176): paths here are an argv array, never a shell string.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = 'packages/sdk/template';
/* the template's entry points and their names in a plugin repo (init-plugin.mjs renames them too) */
export const ENTRY_POINTS = new Map([
    ['AGENTS.plugin.md', 'AGENTS.md'],
    ['CLAUDE.plugin.md', 'CLAUDE.md'],
    ['GEMINI.plugin.md', 'GEMINI.md'],
]);

/** Every file under `dir`, relative to it, sorted. */
export function filesUnder(dir) {
    return fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => path.relative(dir, path.join(e.parentPath, e.name)))
        .sort();
}

/**
 * How a repo's copy stands against the template: 'same'; 'missing'; 'older' (it is an earlier
 * template version, safe to replace); or 'edited' (no template version matches).
 */
export function classify(template, copy, earlier) {
    if (copy === undefined) return 'missing';
    if (copy === template) return 'same';
    return earlier.includes(copy) ? 'older' : 'edited';
}

/**
 * Each template file's state in one repo; `earlierOf(file)` gives its earlier texts. `files`
 * (default: every file under `templateDir`) are the template's names, `targetOf` their names in
 * the repo (default: the same).
 */
export function planRepo(
    templateDir,
    repoDir,
    earlierOf,
    { files = filesUnder(templateDir), targetOf = f => f } = {},
) {
    return files.map(file => {
        const target = path.join(repoDir, targetOf(file));
        const copy = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
        const template = fs.readFileSync(path.join(templateDir, file), 'utf8');
        return { file, state: classify(template, copy, earlierOf(file)) };
    });
}

/** Writes the template's version of every 'older' or 'missing' file; returns what it wrote. */
export function applyPlan(templateDir, repoDir, plan, targetOf = f => f) {
    const written = plan.filter(p => p.state === 'older' || p.state === 'missing');
    for (const { file } of written) {
        const target = path.join(repoDir, targetOf(file));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(templateDir, file), target);
    }
    return written.map(p => p.file);
}

/* every committed version of a template file, from git */
function gitEarlierOf(file) {
    const rel = `${TEMPLATE}/${file}`;
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    return git('log', '--format=%H', '--', rel)
        .split('\n')
        .filter(Boolean)
        .flatMap(sha => {
            try {
                return [git('show', `${sha}:${rel}`)];
            } catch {
                /* the commit that deleted or renamed it has no such file: no version to match */
                return [];
            }
        });
}

/* The plugin repos in `parent`: gameslate-<name> folders with a plugin manifest, each once.
 * A link to another (gameslate-psx -> gameslate-ps1, an old name) is the same repo: synced
 * twice, a `--skip` of one name didn't hold for the other. Only a repo's main checkout counts:
 * a git worktree left beside it (gameslate-ps1-comp5-wt) has a `.git` file, not a folder, and
 * `--write` wrote into its branch too (2026-12-18). */
export function pluginReposIn(parent) {
    return fs
        .readdirSync(parent)
        .filter(n => n.startsWith('gameslate-'))
        .map(n => path.join(parent, n))
        .filter(d => !fs.lstatSync(d).isSymbolicLink())
        .filter(d => fs.existsSync(path.join(d, 'plugin/manifest.json')))
        .filter(isMainCheckout);
}

const isMainCheckout = dir =>
    fs.statSync(path.join(dir, '.git'), { throwIfNoEntry: false })?.isDirectory() === true;

const pluginRepos = () => pluginReposIn(path.dirname(ROOT));

/* the value after every `flag` in argv */
function valuesOf(argv, flag) {
    return argv.flatMap((arg, i) => (arg === flag && argv[i + 1] ? [argv[i + 1]] : []));
}

/* `--skip <repo>`: a repo another agent owns is left alone (unattended-work.md) */
const skippedRepos = argv => new Set(valuesOf(argv, '--skip'));

/** The commit message, each trailer on its own line after a blank one. */
export function commitMessage(message, trailers) {
    return trailers.length ? `${message}\n\n${trailers.join('\n')}` : message;
}

/** The repo's own check-and-commit as an argv array: no shell ever sees the paths. */
export const checkAndCommitArgv = (message, paths) => [
    'tools/check-and-commit.mjs',
    '-m',
    message,
    ...paths,
];

const gitIn = (repo, args, stdio) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', stdio });

/* uncommitted changes (or new files) among `paths`; -z keeps a path with a newline whole */
function dirtyPaths(repo, paths) {
    const r = gitIn(repo, ['status', '--porcelain', '-z', '--', ...paths]);
    if (r.status !== 0) throw new Error(`git status failed in ${repo}: ${r.stderr}`);
    return r.stdout
        .split('\0')
        .filter(Boolean)
        .map(entry => entry.slice(3));
}

/** Runs the repo's check-and-commit on `paths`, its output to `logFd`; returns the exit status. */
export function runCheckAndCommit(repo, paths, message, logFd) {
    const r = spawnSync(process.execPath, checkAndCommitArgv(message, paths), {
        cwd: repo,
        stdio: ['ignore', logFd, logFd],
    });
    return r.status ?? 1;
}

/**
 * Commits `paths` through `committer`, then rebases onto the upstream and pushes. Returns
 * `pushed <sha>` or `failed: <log path>` (the log holds each step's output).
 */
export function commitAndPush(repo, paths, message, committer = runCheckAndCommit) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-claude-'));
    const log = path.join(dir, `${path.basename(repo)}.log`);
    const fd = fs.openSync(log, 'w');
    try {
        const committed = committer(repo, paths, message, fd) === 0;
        const steps = [['pull', '--rebase'], ['push']];
        const pushed =
            committed && steps.every(args => gitIn(repo, args, ['ignore', fd, fd]).status === 0);
        if (!pushed) return `failed: ${log}`;
        const head = gitIn(repo, ['rev-parse', '--short', 'HEAD']);
        if (head.status !== 0) throw new Error(`git rev-parse failed in ${repo}`);
        return `pushed ${head.stdout.trim()}`;
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * One repo's report lines, and its writes when `write`; with `commit` ({ message, committer? })
 * the written paths are committed and pushed. A repo whose to-be-written paths already hold
 * uncommitted edits is skipped, untouched. Returns { lines, stale }.
 */
export function syncRepo({ repo, templateDir, parts, earlierOf, write, commit }) {
    const name = path.basename(repo);
    const plans = parts.map(part => {
        const from = path.join(templateDir, part.from);
        const to = path.join(repo, part.to);
        const prefixed = f => earlierOf(path.posix.join(part.from, f));
        return { part, from, to, plan: planRepo(from, to, prefixed, part) };
    });
    const shownOf = (part, file) => path.posix.join(part.to, part.targetOf(file));
    const writable = plans.flatMap(({ part, plan }) =>
        plan
            .filter(p => p.state === 'older' || p.state === 'missing')
            .map(p => shownOf(part, p.file)),
    );
    const dirty = commit && writable.length ? dirtyPaths(repo, writable) : [];
    const doWrite = write && dirty.length === 0;
    const lines = [];
    let stale = 0;
    for (const { part, from, to, plan } of plans) {
        const written = doWrite ? applyPlan(from, to, plan, part.targetOf) : [];
        for (const { file, state } of plan.filter(p => p.state !== 'same')) {
            const done = written.includes(file) ? ' (updated)' : '';
            if (!done) stale++;
            lines.push(`${name}: ${shownOf(part, file)} ${state}${done}`);
        }
    }
    if (commit && write && writable.length) {
        const result = dirty.length
            ? `skipped: uncommitted edits in ${dirty.join(', ')}`
            : commitAndPush(repo, writable, commit.message, commit.committer);
        lines.push(`${name}: ${result}`);
    }
    return { lines, stale };
}

function main() {
    const argv = process.argv;
    const write = argv.includes('--write');
    const [message] = valuesOf(argv, '--commit');
    if (argv.includes('--commit') && !(write && message)) {
        console.error('--commit "<message>" goes with --write');
        process.exit(2);
    }
    const commit = message
        ? { message: commitMessage(message, valuesOf(argv, '--trailer')) }
        : undefined;
    const skipped = skippedRepos(argv);
    const templateDir = path.join(ROOT, TEMPLATE);
    const cache = new Map();
    const earlierOf = f => cache.get(f) ?? cache.set(f, gitEarlierOf(f)).get(f);
    const entryTarget = f => ENTRY_POINTS.get(f) ?? f;
    /* the .claude/ folder, then the entry points at the repo's root */
    const parts = [
        { from: 'claude', to: '.claude', files: undefined, targetOf: f => f },
        { from: '', to: '', files: [...ENTRY_POINTS.keys()], targetOf: entryTarget },
    ];
    let stale = 0;
    for (const repo of pluginRepos().filter(r => !skipped.has(path.basename(r)))) {
        const result = syncRepo({ repo, templateDir, parts, earlierOf, write, commit });
        result.lines.forEach(line => console.log(line));
        stale += result.stale;
    }
    if (stale) {
        console.log(
            `${stale} out of step${write ? ' (edited copies are left for you)' : ': --write updates the older ones'}`,
        );
        process.exitCode = 1;
    } else console.log('every plugin repo matches the template');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
