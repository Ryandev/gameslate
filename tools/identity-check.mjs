#!/usr/bin/env node
/**
 * Refuses a commit made under an identity `.mailmap` doesn't declare (IDENT-01 to IDENT-07,
 * `docs/specs/identity-check.md` (in the core repo), #224): the author's and the committer's name and email, and every
 * `Co-Authored-By` trailer. It never rewrites history.
 *
 *   node tools/identity-check.mjs ident            # the identity about to commit (hook, check-and-commit)
 *   node tools/identity-check.mjs range <revs>     # the commits a push or pull request adds (CI)
 *   node tools/identity-check.mjs range <revs> --fork   # the same, for a pull request from a fork
 *   node tools/identity-check.mjs range <revs> --merged-forks   # a push: also passes a merged fork's commits
 *
 * `--merged-forks` (IDENT-95 to IDENT-97) is the push's side of `--fork`: once a stranger's pull
 * request is merged, its commits are in `main`'s push range. A commit the strict rule refuses
 * passes only when none of its identities is ours and GitHub says a merged pull request from
 * another repository holds it; any lookup trouble refuses, as without the flag.
 *
 * `--fork` (IDENT-90 to IDENT-94, #898) lets an identity through that `.mailmap` doesn't declare
 * when neither its name nor its address is one of ours (declared, or mapped from); ours stay held
 * to the declared rule. Only CI's workflow gives it, for a pull request from another repository.
 *
 * Exit 0 clean, 1 an undeclared identity, 2 it couldn't check. In `range` mode (CI's log is public)
 * a problem names the commit and what is wrong (name or email), never the value: an address the
 * maintainer didn't mean to publish must not be printed by the check that found it.
 *
 * What `.mailmap` declares: the proper name and email at the head of each line. The commit-side
 * address a line maps from is NOT declared, so mapping an old address onto a declared one doesn't
 * make the old one acceptable.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAILMAP_FILE = '.mailmap';
export const TOOL_FILE = 'tools/identity-check.mjs';
/** Claude's co-author address; the model in the name changes, so the name is a pattern. */
export const CLAUDE_EMAIL = 'noreply@anthropic.com';
export const CLAUDE_NAME_PATTERN = /^Claude(?: (?:Opus|Sonnet|Haiku|Fable) \d+(?:\.\d+)*)?$/;
/**
 * The committer GitHub stamps on the merge commits it makes (a PR merge, "Update branch"). Allowed
 * as a committer only, and only on a commit whose author is declared: GitHub puts the account's
 * primary email on the author; the maintainer's "Keep my email addresses private" setting makes it
 * the declared noreply address (IDENT-11), and without that setting it is refused.
 */
export const GITHUB_MADE_COMMIT_COMMITTER = { name: 'GitHub', email: 'noreply@github.com' };
/**
 * The author Dependabot's commits carry (its public noreply address, the one `dependabot[bot]`
 * has on GitHub). Allowed as an author only, and only with GitHub as committer, the shape
 * Dependabot's pull requests have (IDENT-12); as a committer, or beside any other committer, it is
 * refused like any undeclared identity.
 */
export const DEPENDABOT_AUTHOR = {
    name: 'dependabot[bot]',
    email: '49699333+dependabot[bot]@users.noreply.github.com',
};

const sameEmail = (a, b) => a.toLowerCase() === b.toLowerCase();

/**
 * The identities `.mailmap` declares: `[{ name, email }]`, from the head of each line. A line must
 * parse whole (`Name <email>`, then optionally the address it maps from, with or without that
 * address's name), and a file that declares no one is refused: nothing could be checked.
 */
export function parseMailmap(text) {
    const declared = [];
    text.split('\n').forEach((raw, index) => {
        const line = raw.trim();
        if (line === '' || line.startsWith('#')) return;
        const head = /^([^<]*?)\s*<([^<>\s]+)>(.*)$/.exec(line);
        if (!head || head[1] === '')
            throw new Error(`${MAILMAP_FILE} line ${index + 1}: expected "Name <email>" first`);
        if (!/^(?:\s+[^<>]*?\s*<[^<>\s]+>)?\s*$/.test(head[3]))
            throw new Error(
                `${MAILMAP_FILE} line ${index + 1}: expected nothing, or the address it maps from, after "Name <email>"`,
            );
        declared.push({ name: head[1], email: head[2] });
    });
    if (declared.length === 0) throw new Error(`${MAILMAP_FILE} declares no one`);
    return declared;
}

/**
 * The names and addresses a `.mailmap` line maps from (`Name <email> Old <old@x>`): identities of
 * ours that aren't declared. A name is optional there, so it may be empty.
 */
export function parseMailmapAliases(text) {
    const aliases = [];
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line === '' || line.startsWith('#')) continue;
        const tail = /^[^<]*?\s*<[^<>\s]+>\s+([^<>]*?)\s*<([^<>\s]+)>\s*$/.exec(line);
        if (tail) aliases.push({ name: tail[1], email: tail[2] });
    }
    return aliases;
}

/** `Name <email>` (a trailer's value) or git's `Name <email> 1700000000 +0000`; undefined when it isn't one. */
export function parseIdentity(text) {
    const match = /^(.*?)\s*<([^<>]*)>(?:\s+\d+\s+[+-]\d{4})?\s*$/.exec(text.trim());
    return match ? { name: match[1], email: match[2] } : undefined;
}

/** Whether `identity` is declared: the exact pair, or Claude's pattern when `.mailmap` declares its address. */
export function isDeclared(identity, declared) {
    if (declared.some(d => d.name === identity.name && sameEmail(d.email, identity.email)))
        return true;
    return (
        sameEmail(identity.email, CLAUDE_EMAIL) &&
        CLAUDE_NAME_PATTERN.test(identity.name) &&
        declared.some(d => sameEmail(d.email, CLAUDE_EMAIL))
    );
}

/** Which parts of `identity` aren't declared: `[]`, or any of `'name'`, `'email'`. */
export function undeclaredParts(identity, declared) {
    if (isDeclared(identity, declared)) return [];
    const emailKnown = declared.some(d => sameEmail(d.email, identity.email));
    const nameKnown = declared.some(d => d.name === identity.name);
    const parts = [];
    if (!emailKnown && !sameEmail(identity.email, CLAUDE_EMAIL)) parts.push('email');
    if (!nameKnown && !CLAUDE_NAME_PATTERN.test(identity.name)) parts.push('name');
    /* both parts are declared, but not as a pair (a declared name on another declared email) */
    return parts.length ? parts : ['name and email together'];
}

const isGitHubCommitter = identity =>
    identity.name === GITHUB_MADE_COMMIT_COMMITTER.name &&
    sameEmail(identity.email, GITHUB_MADE_COMMIT_COMMITTER.email);

const isDependabot = identity =>
    identity.name === DEPENDABOT_AUTHOR.name && sameEmail(identity.email, DEPENDABOT_AUTHOR.email);

/** Whether neither the name nor the address of `identity` is one of `ours` (case aside). */
function isOutsider(identity, ours) {
    return !ours.some(
        o =>
            sameEmail(o.email, identity.email) ||
            (o.name !== '' && o.name.toLowerCase() === identity.name.toLowerCase()),
    );
}

/**
 * The problems of one commit: `[{ role, parts }]`. `commit` is
 * `{ author, committer, trailers }`, each identity `{ name, email }`. With `options.ours` (a fork's
 * pull request), an identity that isn't one of `ours` is not a problem.
 */
export function commitProblems(commit, declared, options = {}) {
    const problems = [];
    const note = (role, identity) => {
        if (options.ours && isOutsider(identity, options.ours)) return;
        const parts = undeclaredParts(identity, declared);
        if (parts.length) problems.push({ role, parts });
    };
    if (!(isDependabot(commit.author) && isGitHubCommitter(commit.committer)))
        note('author', commit.author);
    if (!isGitHubCommitter(commit.committer)) note('committer', commit.committer);
    for (const trailer of commit.trailers) note('Co-Authored-By trailer', trailer);
    return problems;
}

/**
 * The `Co-Authored-By` identities in a commit message. A trailer line that isn't `Name <email>`
 * is itself a problem: the identity can't be read, so it can't be declared.
 */
export function parseTrailers(message) {
    const found = [];
    for (const line of message.split('\n')) {
        const match = /^co-authored-by\s*:\s*(.*)$/i.exec(line.trim());
        if (!match) continue;
        found.push(parseIdentity(match[1]) ?? { name: match[1], email: '' });
    }
    return found;
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/** `git log`'s records for a revision range, as `{ sha, author, committer, trailers }`. */
export function parseLog(output) {
    return output
        .split(RECORD)
        .filter(record => record.trim() !== '')
        .map(record => {
            const [sha, an, ae, cn, ce, ...body] = record.trim().split(FIELD);
            return {
                sha: sha.trim(),
                author: { name: an, email: ae },
                committer: { name: cn, email: ce },
                trailers: parseTrailers(body.join(FIELD)),
            };
        });
}

function gitOut(args, spawn, cwd) {
    const result = spawn('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (result.error || result.status !== 0)
        return { ok: false, text: String(result.stderr ?? result.error ?? '') };
    return { ok: true, text: String(result.stdout) };
}

/**
 * The commit that added this tool, when it is committed in this repo: commits before it were made
 * before the rule and stay as they are (they hold identities no one can rewrite), so a range that
 * reaches back past it (a new branch, a force-pushed one) is cut there.
 */
function adoptionCutoff(spawn, cwd) {
    const added = gitOut(['log', '--diff-filter=A', '--format=%H', '--', TOOL_FILE], spawn, cwd);
    const oldest = added.ok ? added.text.trim().split('\n').filter(Boolean).pop() : undefined;
    if (!oldest) return [];
    const parent = gitOut(['rev-parse', '--verify', '-q', `${oldest}^`], spawn, cwd);
    return parent.ok ? ['--not', parent.text.trim()] : [];
}

/** The problems of every commit in `range`: `{ kind: 'checked', problems }` or `{ kind: 'failed', reason }`. */
export function checkRange(range, declared, spawn = spawnSync, cwd = undefined) {
    return rangeProblems(range, declared, { spawn, cwd, ours: undefined });
}

/** `checkRange` for a pull request from a fork: an identity that isn't one of ours is no problem (IDENT-90). */
export function checkForkRange(range, declared, spawn = spawnSync, cwd = undefined) {
    return rangeProblems(range, declared, { spawn, cwd, ours: readOurs(cwd) });
}

function rangeCommits(range, { spawn, cwd }) {
    const format = ['%H', '%an', '%ae', '%cn', '%ce', '%B'].join('%x1f');
    const log = gitOut(
        ['log', `--format=%x1e${format}`, range, ...adoptionCutoff(spawn, cwd), '--'],
        spawn,
        cwd,
    );
    if (!log.ok) return { kind: 'failed', reason: `git log ${range} failed: ${log.text.trim()}` };
    return { kind: 'checked', commits: parseLog(log.text) };
}

function rangeProblems(range, declared, { spawn, cwd, ours }) {
    const found = rangeCommits(range, { spawn, cwd });
    if (found.kind === 'failed') return found;
    const problems = [];
    for (const commit of found.commits)
        for (const problem of commitProblems(commit, declared, { ours }))
            problems.push({ sha: commit.sha, ...problem });
    return { kind: 'checked', problems };
}

/**
 * Whether one pull request from GitHub's `commits/{sha}/pulls` is a merged one from another
 * repository. A deleted fork has no head repository: it counts when merged into the default branch.
 */
export function isMergedForkPull(pull, repository) {
    if (!pull || !pull.merged_at) return false;
    const headRepo = pull.head?.repo;
    if (headRepo) return String(headRepo.full_name).toLowerCase() !== repository.toLowerCase();
    return pull.base?.ref !== undefined && pull.base.ref === pull.base.repo?.default_branch;
}

/**
 * The lookup `--merged-forks` uses: the pull requests that hold a commit, from GitHub's REST API.
 * It throws on a missing token or repository and on any answer but 200: the caller refuses then.
 */
export function githubPullsLookup(env = process.env, fetchImpl = fetch) {
    return async sha => {
        const token = env.GH_TOKEN || env.GITHUB_TOKEN;
        const repository = env.GITHUB_REPOSITORY;
        if (!token) throw new Error('no GH_TOKEN or GITHUB_TOKEN');
        if (!repository) throw new Error('no GITHUB_REPOSITORY');
        const response = await fetchImpl(
            `https://api.github.com/repos/${repository}/commits/${sha}/pulls`,
            {
                headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: `Bearer ${token}`,
                    'X-GitHub-Api-Version': '2022-11-28',
                },
            },
        );
        if (response.status !== 200) throw new Error(`GitHub answered ${response.status}`);
        const pulls = await response.json();
        if (!Array.isArray(pulls)) throw new Error('GitHub gave no list of pull requests');
        return pulls;
    };
}

/**
 * `checkRange` for a push (IDENT-95 to IDENT-97): a commit the strict rule refuses is passed only
 * when the fork rule passes it (none of its identities is ours) and `lookup(sha)` finds a merged
 * pull request from another repository. `lookup` is asked only for such a commit.
 */
export async function checkMergedForkRange(range, declared, options) {
    const { lookup, repository, spawn = spawnSync, cwd = undefined } = options;
    const found = rangeCommits(range, { spawn, cwd });
    if (found.kind === 'failed') return found;
    const ours = readOurs(cwd);
    const problems = [];
    for (const commit of found.commits) {
        const strict = commitProblems(commit, declared);
        if (strict.length === 0) continue;
        let merged = false;
        if (commitProblems(commit, declared, { ours }).length === 0) {
            try {
                const pulls = await lookup(commit.sha);
                merged = pulls.some(pull => isMergedForkPull(pull, repository));
            } catch {
                /* Reported: the commit stays a problem below, so the check exits 1 naming it. */
                merged = false;
            }
        }
        if (!merged) for (const problem of strict) problems.push({ sha: commit.sha, ...problem });
    }
    return { kind: 'checked', problems };
}

/** The identity about to commit, from `git var`: `{ kind: 'checked', problems }` or `{ kind: 'failed', reason }`. */
export function checkPendingIdentity(declared, spawn = spawnSync, cwd = undefined) {
    const problems = [];
    for (const [role, variable] of [
        ['author', 'GIT_AUTHOR_IDENT'],
        ['committer', 'GIT_COMMITTER_IDENT'],
    ]) {
        const out = gitOut(['var', variable], spawn, cwd);
        if (!out.ok)
            return { kind: 'failed', reason: `git var ${variable} failed: ${out.text.trim()}` };
        const identity = parseIdentity(out.text);
        if (!identity) return { kind: 'failed', reason: `git var ${variable} gave no identity` };
        const parts = undeclaredParts(identity, declared);
        if (parts.length) problems.push({ role, parts, identity });
    }
    return { kind: 'checked', problems };
}

/** Commit-message trailers against `.mailmap`, for a message about to be committed. */
export function checkMessageTrailers(message, declared) {
    return parseTrailers(message).flatMap(identity => {
        const parts = undeclaredParts(identity, declared);
        return parts.length ? [{ role: 'Co-Authored-By trailer', parts, identity }] : [];
    });
}

/** The declared identities of the repository at `cwd`; throws when `.mailmap` is missing or malformed. */
export function readDeclared(cwd = process.cwd()) {
    const top = gitOut(['rev-parse', '--show-toplevel'], spawnSync, cwd);
    const file = join(top.ok ? top.text.trim() : cwd, MAILMAP_FILE);
    if (!existsSync(file))
        throw new Error(`${MAILMAP_FILE} is missing, so no identity is declared (${file})`);
    return parseMailmap(readFileSync(file, 'utf8'));
}

/** Every identity that is ours: the declared ones and the names and addresses a line maps from. */
export function readOurs(cwd = process.cwd()) {
    const declared = readDeclared(cwd);
    const top = gitOut(['rev-parse', '--show-toplevel'], spawnSync, cwd);
    const text = readFileSync(join(top.ok ? top.text.trim() : cwd, MAILMAP_FILE), 'utf8');
    return [...declared, ...parseMailmapAliases(text)];
}

/** A problem as a line; the value shows only when `reveal` (a local terminal, never CI's log). */
export function describeProblem(problem, reveal) {
    const where = problem.sha ? `commit ${problem.sha.slice(0, 7)}: ` : '';
    const value =
        reveal && problem.identity ? ` (${problem.identity.name} <${problem.identity.email}>)` : '';
    return `${where}the ${problem.role}'s ${problem.parts.join(' and ')} isn't declared in ${MAILMAP_FILE}${value}`;
}

function runCheck(mode, range, flag, declared) {
    const env = process.env;
    if (mode === 'ident') return checkPendingIdentity(declared);
    if (flag === '--fork') return checkForkRange(range, declared);
    if (flag === '--merged-forks')
        return checkMergedForkRange(range, declared, {
            /* CI's own variables (GH_TOKEN, GITHUB_REPOSITORY), not a machine's settings */
            lookup: githubPullsLookup(env),
            repository: env.GITHUB_REPOSITORY ?? '',
        });
    return checkRange(range, declared);
}

async function main(argv) {
    const [mode, range, ...flags] = argv;
    const fork = flags.length === 1 && flags[0] === '--fork';
    const merged = flags.length === 1 && flags[0] === '--merged-forks';
    const wellFormed =
        mode === 'ident'
            ? argv.length === 1
            : mode === 'range' &&
              range &&
              !range.startsWith('-') &&
              (flags.length === 0 || fork || merged);
    if (!wellFormed) {
        console.error(
            'usage: identity-check.mjs ident | range <rev-range> [--fork | --merged-forks]',
        );
        process.exit(2);
    }
    let declared;
    try {
        declared = readDeclared();
    } catch (error) {
        /* Reported: no declared identities means nothing could be checked; exits 2 */
        console.error(`identity check: ${error.message}`);
        process.exit(2);
    }
    const result = await runCheck(mode, range, flags[0], declared);
    if (result.kind === 'failed') {
        console.error(`identity check: ${result.reason}, so nothing could be checked.`);
        process.exit(2);
    }
    for (const problem of result.problems)
        console.error(describeProblem(problem, mode === 'ident'));
    if (result.problems.length === 0) return;
    console.error(
        mode === 'ident'
            ? 'identity check: set user.name and user.email (git config) to a declared identity; history is never rewritten.'
            : `identity check: the commits above in ${range} were made under an identity ${MAILMAP_FILE} doesn't declare.`,
    );
    process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
