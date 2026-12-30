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
 *   --repo <dir>   (repeatable) sync that plugin repo's folder, a worktree of it too, instead of
 *       every repo beside the core
 * Besides the agent files, the repo's copies of the core's own files (`plugin-core-copies.mjs`:
 * tools, checks, the dependabot file) follow the same older-or-edited rule, and so does the release
 * workflow, with the plugin's id filled in. The files that must
 * move with them but differ per repo (.mailmap, the hook, vitest and eslint config, the
 * env-example and sandbox-globals tests) are only named when they lack a line of the template's:
 * never written.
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
import { COMPANION_FILES, CORE_COPIES, FILLED_COPIES } from './plugin-core-copies.mjs';
import { pluginNameOf, sameRepoName } from './plugin-repo-names.mjs';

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
 * the repo (default: the same), `fill` a template text as the repo holds it (default: as it is).
 */
export function planRepo(
    templateDir,
    repoDir,
    earlierOf,
    { files = filesUnder(templateDir), targetOf = f => f, fill = t => t } = {},
) {
    return files.map(file => {
        const target = path.join(repoDir, targetOf(file));
        const copy = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
        const template = fill(fs.readFileSync(path.join(templateDir, file), 'utf8'), repoDir);
        const earlier = earlierOf(file).map(text => fill(text, repoDir));
        return { file, state: classify(template, copy, earlier) };
    });
}

/** Writes the template's version of every 'older' or 'missing' file; returns what it wrote. */
export function applyPlan(templateDir, repoDir, plan, { targetOf = f => f, fill = t => t } = {}) {
    const written = plan.filter(p => p.state === 'older' || p.state === 'missing');
    for (const { file } of written) {
        const target = path.join(repoDir, targetOf(file));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const text = fs.readFileSync(path.join(templateDir, file), 'utf8');
        fs.writeFileSync(target, fill(text, repoDir));
    }
    return written.map(p => p.file);
}

/**
 * The part for the files a plugin repo holds as copies of the core's own (`CORE_COPIES`): the
 * file names are the core's, `targetOf` gives the repo's, and `earlierOf` the core file's
 * earlier versions. `base` is the core folder to read from.
 */
export function copiesPart({ base, copies, earlierOf }) {
    const toPlugin = new Map(copies.map(([plugin, core]) => [core, plugin]));
    return {
        from: '',
        to: '',
        base,
        files: [...toPlugin.keys()],
        targetOf: f => toPlugin.get(f) ?? f,
        earlierOf,
    };
}

/** The part for the files a repo holds with its own plugin id for `{{id}}` (`FILLED_COPIES`). */
export function filledPart(copies) {
    const toPlugin = new Map(copies.map(([plugin, template]) => [template, plugin]));
    return {
        from: '',
        to: '',
        files: [...toPlugin.keys()],
        targetOf: f => toPlugin.get(f) ?? f,
        fill: (text, repo) => {
            const manifest = fs.readFileSync(path.join(repo, 'plugin/manifest.json'), 'utf8');
            return text.replaceAll('{{id}}', JSON.parse(manifest).id);
        },
    };
}

/**
 * The template's lines a repo's companion file lacks, one `<repo>: <path> ...` line per file
 * that lacks any, or is missing. `companions` is `[path in the repo, path in the template]`. A
 * line of the template that is blank, a comment, or holds a `{{` placeholder is not compared:
 * those are the repo's own. Never writes: these files carry per-repo edits.
 */
export function driftLines({ repo, templateDir, companions }) {
    const name = path.basename(repo);
    return companions.flatMap(([file, templateFile]) => {
        const target = path.join(repo, file);
        const templatePath = path.join(templateDir, templateFile);
        if (!fs.existsSync(templatePath)) return [];
        if (!fs.existsSync(target)) return [`${name}: ${file} missing (the template has it)`];
        const has = new Set(
            fs
                .readFileSync(target, 'utf8')
                .split('\n')
                .map(l => l.trim()),
        );
        const lacks = fs
            .readFileSync(templatePath, 'utf8')
            .split('\n')
            .map(l => l.trim())
            .filter(l => l && !l.startsWith('#') && !l.startsWith('//') && !l.includes('{{'))
            .filter(l => !has.has(l));
        return lacks.map(l => `${name}: ${file} lacks the template's line: ${l}`);
    });
}

/* every committed version of a template file, from git */
function gitEarlierOf(file) {
    return gitHistoryOf(`${TEMPLATE}/${file}`);
}

/* every committed version of a file (path from the core's root), from git */
function gitHistoryOf(rel) {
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

/* The plugin repos in `parent`: folders named as one (`plugin-repo-names.mjs`) with a plugin
 * manifest, each once. A link to another (mabelguide-psx -> mabelguide-ps1, an old name) is the same repo: synced
 * twice, a `--skip` of one name didn't hold for the other. Only a repo's main checkout counts:
 * a git worktree left beside it (mabelguide-ps1-comp5-wt) has a `.git` file, not a folder, and
 * `--write` wrote into its branch too (2026-12-18). */
export function pluginReposIn(parent) {
    return fs
        .readdirSync(parent)
        .filter(n => pluginNameOf(n) !== undefined)
        .map(n => path.join(parent, n))
        .filter(d => !fs.lstatSync(d).isSymbolicLink())
        .filter(d => fs.existsSync(path.join(d, 'plugin/manifest.json')))
        .filter(isMainCheckout);
}

const isMainCheckout = dir =>
    fs.statSync(path.join(dir, '.git'), { throwIfNoEntry: false })?.isDirectory() === true;

const pluginRepos = () => pluginReposIn(path.dirname(ROOT));

/* the value after every `flag` in argv; a flag with no value, or followed by another flag
 * (`--commit --write`), is an error naming it, never a message of "--write" */
export function valuesOf(argv, flag) {
    return argv.flatMap((arg, i) => {
        if (arg !== flag) return [];
        const value = argv[i + 1];
        if (value === undefined || value.startsWith('--'))
            throw new Error(`${flag} needs a value, not ${value ?? 'nothing'}`);
        return [value];
    });
}

/* `--skip <repo>`: a repo another agent owns is left alone (unattended-work.md) */
export const skippedRepos = argv => new Set(valuesOf(argv, '--skip'));

/** `repos` (folders) without the skipped ones, a repo skipped under either of its names. */
export function withoutSkipped(repos, skipped) {
    const names = [...skipped];
    return repos.filter(repo => !names.some(name => sameRepoName(name, path.basename(repo))));
}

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

/* the one branch a sync commits to when the repo doesn't name its default (every plugin repo's) */
const FALLBACK_BRANCH = 'main';

/* Every changed path in the tree. -z keeps a path with a newline whole; a rename or copy entry
 * is followed by its old path as an entry of its own. */
export function statusEntries(repo, git = gitIn) {
    const r = git(repo, ['status', '--porcelain=v1', '-z', '-uall']);
    if (r.status !== 0) throw new Error(`git status failed in ${repo}: ${r.stderr}`);
    const parts = r.stdout.split('\0');
    const entries = [];
    for (let i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        const tracked = !parts[i].startsWith('??');
        entries.push({ tracked, path: parts[i].slice(3) });
        if (/[RC]/.test(parts[i].slice(0, 2)) && parts[i + 1]) {
            entries.push({ tracked, path: parts[i + 1] });
            i++;
        }
    }
    return entries;
}

/* the commits ahead of the upstream, short shas; none when the branch has no upstream */
function unpushedIn(repo, git = gitIn) {
    const r = git(repo, ['rev-list', '--abbrev-commit', '@{u}..HEAD']);
    return r.status === 0 ? r.stdout.split('\n').filter(Boolean) : [];
}

/**
 * Where a sync may commit and push: the default branch, tracking origin/<the same branch>.
 * `{ kind: 'ready', branch }` or `{ kind: 'refused', why }`.
 */
export function pushTarget(repo, git = gitIn) {
    const head = git(repo, ['symbolic-ref', '--short', 'HEAD']);
    if (head.status !== 0) return { kind: 'refused', why: 'HEAD is detached' };
    const branch = head.stdout.trim();
    const origin = git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    const defaultBranch =
        origin.status === 0 ? origin.stdout.trim().replace(/^origin\//, '') : FALLBACK_BRANCH;
    if (branch !== defaultBranch)
        return { kind: 'refused', why: `on ${branch}, not the default branch ${defaultBranch}` };
    const up = git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    const upstream = up.status === 0 ? up.stdout.trim() : 'none';
    if (upstream !== `origin/${branch}`)
        return { kind: 'refused', why: `upstream is ${upstream}, not origin/${branch}` };
    return { kind: 'ready', branch };
}

/** The push's argv: an explicit target, never a force. */
export const pushArgv = branch => ['push', 'origin', `HEAD:${branch}`];

/** Runs the repo's check-and-commit on `paths`, its output to `logFd`; returns the exit status. */
export function runCheckAndCommit(repo, paths, message, logFd) {
    const r = spawnSync(process.execPath, checkAndCommitArgv(message, paths), {
        cwd: repo,
        stdio: ['ignore', logFd, logFd],
    });
    return r.status ?? 1;
}

/* what a failed run left in the repo: the unpushed commits, or the uncommitted synced files */
function leftBehind(repo, paths, git) {
    const ahead = unpushedIn(repo, git);
    if (ahead.length) return ` (unpushed: ${ahead.join(', ')})`;
    const dirty = statusEntries(repo, git).filter(e => paths.includes(e.path));
    return dirty.length ? ` (uncommitted: ${dirty.map(e => e.path).join(', ')})` : '';
}

/**
 * Commits `paths` through `committer`, rebases onto the upstream and pushes `HEAD:<branch>`.
 * Returns `pushed <sha>`, or `failed: <log path>` (the log holds each step's output) naming
 * what is left behind. A failed rebase is aborted: a repo left mid-rebase blocks every later run.
 */
export function commitAndPush({
    repo,
    paths,
    message,
    branch,
    committer = runCheckAndCommit,
    git = gitIn,
}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-claude-'));
    const log = path.join(dir, `${path.basename(repo)}.log`);
    const fd = fs.openSync(log, 'w');
    const quiet = ['ignore', fd, fd];
    try {
        const committed = committer(repo, paths, message, fd) === 0;
        const rebased =
            committed && git(repo, ['pull', '--rebase', 'origin', branch], quiet).status === 0;
        if (committed && !rebased) git(repo, ['rebase', '--abort'], quiet);
        const pushed = rebased && git(repo, pushArgv(branch), quiet).status === 0;
        if (!pushed) return `failed: ${log}${leftBehind(repo, paths, git)}`;
        const head = git(repo, ['rev-parse', '--short', 'HEAD']);
        if (head.status !== 0) throw new Error(`git rev-parse failed in ${repo}`);
        fs.rmSync(dir, { recursive: true, force: true });
        return `pushed ${head.stdout.trim()}`;
    } finally {
        fs.closeSync(fd);
    }
}

/* Why a repo can't be committed to now, or undefined; read before anything is written. */
function blockerOf({ repo, writable, entries, git }) {
    const dirty = entries.filter(e => writable.includes(e.path)).map(e => e.path);
    if (dirty.length) return `skipped: uncommitted edits in ${dirty.join(', ')}`;
    const target = pushTarget(repo, git);
    if (target.kind === 'refused') return `skipped: ${target.why}`;
    const ahead = unpushedIn(repo, git);
    if (ahead.length)
        return `skipped: unpushed commits (${ahead.join(', ')}) a push would send too`;
    /* pull --rebase refuses any tracked edit, ours or not */
    const tracked = entries.filter(e => e.tracked).map(e => e.path);
    if (tracked.length) return `skipped: uncommitted edits in ${tracked.join(', ')}`;
    return undefined;
}

/* what an earlier failed run left in a repo that already matches the template, or undefined */
function strandedOf({ repo, synced, entries, git }) {
    const ahead = unpushedIn(repo, git);
    if (ahead.length) return `failed: unpushed commits (${ahead.join(', ')}) from an earlier run`;
    const files = entries.filter(e => synced.includes(e.path)).map(e => e.path);
    if (files.length)
        return `failed: uncommitted synced files ${files.join(', ')} from an earlier run`;
    return undefined;
}

/* the repo's changed paths, and why a commit there is blocked (neither is read without one) */
function inspectRepo({ repo, writable, committing, git }) {
    if (!committing) return { entries: [], blocker: undefined };
    const entries = statusEntries(repo, git);
    const blocker = writable.length ? blockerOf({ repo, writable, entries, git }) : undefined;
    return { entries, blocker };
}

/* each part's plan, the repo paths a write would change, and every synced repo path */
function plansOf({ repo, templateDir, parts, earlierOf }) {
    const plans = parts.map(part => {
        /* a part may come from elsewhere than the template (the core's own copies): its `base`
         * and its own `earlierOf` */
        const from = path.join(part.base ?? templateDir, part.from);
        const to = path.join(repo, part.to);
        const prefixed = part.earlierOf ?? (f => earlierOf(path.posix.join(part.from, f)));
        return { part, from, to, plan: planRepo(from, to, prefixed, part) };
    });
    const shownOf = (part, file) => path.posix.join(part.to, part.targetOf(file));
    const writable = plans.flatMap(({ part, plan }) =>
        plan
            .filter(p => p.state === 'older' || p.state === 'missing')
            .map(p => shownOf(part, p.file)),
    );
    const synced = plans.flatMap(({ part, plan }) => plan.map(p => shownOf(part, p.file)));
    return { plans, writable, synced, shownOf };
}

/* the repo's commit line: why it was skipped, the push's outcome, or what an earlier run left */
function commitResult({ repo, writable, synced, entries, blocker, commit, git }) {
    if (!writable.length) return strandedOf({ repo, synced, entries, git });
    if (blocker !== undefined) return blocker;
    return commitAndPush({
        repo,
        paths: writable,
        message: commit.message,
        branch: pushTarget(repo, git).branch,
        committer: commit.committer,
        git,
    });
}

/**
 * One repo's report lines, and its writes when `write`; with `commit` ({ message, committer?,
 * git? }) the written paths are committed and pushed. A repo that can't be pushed to or holds
 * uncommitted edits is skipped before anything is written; with `commit`, what an earlier
 * failed run left (an unpushed commit, uncommitted synced files) is reported `failed:`.
 * Returns { lines, stale }; a failed repo counts as stale.
 */
export function syncRepo({ repo, templateDir, parts, earlierOf, write, commit, companions = [] }) {
    const name = path.basename(repo);
    const { plans, writable, synced, shownOf } = plansOf({ repo, templateDir, parts, earlierOf });
    const committing = Boolean(commit && write);
    const git = commit?.git ?? gitIn;
    const { entries, blocker } = inspectRepo({ repo, writable, committing, git });
    const doWrite = write && blocker === undefined;
    const lines = [];
    let stale = 0;
    for (const { part, from, to, plan } of plans) {
        const written = doWrite ? applyPlan(from, to, plan, part) : [];
        for (const { file, state } of plan.filter(p => p.state !== 'same')) {
            const done = written.includes(file) ? ' (updated)' : '';
            if (!done) stale++;
            lines.push(`${name}: ${shownOf(part, file)} ${state}${done}`);
        }
    }
    /* named, never written: they carry the repo's own edits (a person, a list it adds to) */
    const drift = driftLines({ repo, templateDir, companions });
    lines.push(...drift);
    stale += drift.length;
    if (!committing) return { lines, stale };
    const result = commitResult({ repo, writable, synced, entries, blocker, commit, git });
    if (result?.startsWith('failed')) stale++;
    if (result) lines.push(`${name}: ${result}`);
    return { lines, stale };
}

/**
 * `syncRepo`, but a git call that throws in one repo is that repo's `failed:` line, so the
 * others still run.
 */
export function syncRepoReported(args) {
    try {
        return syncRepo(args);
    } catch (error) {
        /* Reported: the repo's line reads `failed: <message>` and the run exits non-zero. */
        return { lines: [`${path.basename(args.repo)}: failed: ${error.message}`], stale: 1 };
    }
}

/**
 * The repos to sync: each `--repo <dir>` (a plugin repo's folder, a git worktree of it too: the
 * one way to write into a worktree), else every plugin repo beside the core. A folder with no
 * `plugin/manifest.json` is no plugin repo and throws.
 */
export function targetRepos(argv, discovered) {
    const named = valuesOf(argv, '--repo').map(d => path.resolve(d));
    for (const dir of named)
        if (!fs.existsSync(path.join(dir, 'plugin/manifest.json')))
            throw new Error(`--repo ${dir} has no plugin/manifest.json: not a plugin repo`);
    return named.length ? named : discovered();
}

function main() {
    const argv = process.argv;
    const write = argv.includes('--write');
    const at = argv.indexOf('--commit');
    if (at >= 0 && !(write && argv[at + 1] && !argv[at + 1].startsWith('--'))) {
        console.error('--commit "<message>" goes with --write');
        process.exit(2);
    }
    let commit;
    let skipped;
    let repos;
    try {
        const [message] = valuesOf(argv, '--commit');
        if (message) commit = { message: commitMessage(message, valuesOf(argv, '--trailer')) };
        skipped = skippedRepos(argv);
        repos = targetRepos(argv, pluginRepos);
    } catch (error) {
        /* Reported: a flag without its value is refused with exit 2, naming the flag. */
        console.error(error.message);
        process.exit(2);
    }
    const templateDir = path.join(ROOT, TEMPLATE);
    const cache = new Map();
    const earlierOf = f => cache.get(f) ?? cache.set(f, gitEarlierOf(f)).get(f);
    const entryTarget = f => ENTRY_POINTS.get(f) ?? f;
    /* the .claude/ folder, then the entry points at the repo's root */
    const coreCache = new Map();
    const coreEarlierOf = f => coreCache.get(f) ?? coreCache.set(f, gitHistoryOf(f)).get(f);
    const parts = [
        { from: 'claude', to: '.claude', files: undefined, targetOf: f => f },
        { from: '', to: '', files: [...ENTRY_POINTS.keys()], targetOf: entryTarget },
        copiesPart({ base: ROOT, copies: CORE_COPIES, earlierOf: coreEarlierOf }),
        filledPart(FILLED_COPIES),
    ];
    let stale = 0;
    for (const repo of withoutSkipped(repos, skipped)) {
        const result = syncRepoReported({
            repo,
            templateDir,
            parts,
            earlierOf,
            write,
            commit,
            companions: COMPANION_FILES,
        });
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
