#!/usr/bin/env node
/*
 * The `review-gate` commit status (docs/specs/review-gate.md, #182): a pull request passes when the
 * latest review comment by the repository's owner says `ready` and covers the head, or an ancestor
 * of it with only plain merges of `main` since. Run by .github/workflows/review-gate.yml with
 * GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER and PR_NUMBER in the environment.
 * Comment bodies are data: they are matched here and never reach a shell.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strayFiles } from './stray-merge-check.mjs';

/** The first line of a review, the literal one `.claude/rules/pull-requests.md` names. */
export const REVIEW_LINE =
    /^(Review|Re-review|Re-Review) \(lead session\) of ([0-9a-f]{12,40}): (ready|changes needed[^\n]*)$/;

/* A review line whose sha is too short to count: a 7-character prefix can be matched by a ground head. */
const SHORT_SHA_LINE = /^(Review|Re-review|Re-Review) \(lead session\) of [0-9a-f]{1,11}: /;

/** What a comment says as a review, or `undefined` when its first line isn't one. */
export function parseReview(body) {
    const match = REVIEW_LINE.exec(body.split('\n')[0].replace(/[ \t\r]+$/, ''));
    if (!match) return undefined;
    return { sha: match[2], verdict: match[3] === 'ready' ? 'ready' : 'changes-needed' };
}

/** The latest review by `owner`, by the order the comments were written. */
export function latestReview(comments, owner) {
    const mine = comments
        .filter(comment => comment.login.toLowerCase() === owner.toLowerCase())
        .map(comment => ({ ...comment, review: parseReview(comment.body) }))
        .filter(comment => comment.review !== undefined);
    mine.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    return mine.at(-1)?.review;
}

/**
 * `{ pass, reason }` for a pull request. `since(sha)` lists the first-parent commits after `sha`
 * up to the head, oldest first, each `{ sha, parents, secondParentOnMain, strayFiles }`, or `null` when `sha`
 * is not in the head's history.
 */
export function judge({ comments, owner, head, since }) {
    const review = latestReview(comments, owner);
    if (!review) {
        const newest = comments
            .filter(comment => comment.login.toLowerCase() === owner.toLowerCase())
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
            .at(-1);
        const short =
            newest !== undefined &&
            SHORT_SHA_LINE.test(newest.body.split('\n')[0].replace(/[ \t\r]+$/, ''));
        return {
            pass: false,
            reason: `no review by ${owner} of the form "Review (lead session) of <sha>: ready"${short ? '; reviews need a sha of 12 to 40 characters' : ''}`,
        };
    }
    if (review.verdict === 'changes-needed')
        return { pass: false, reason: `the latest review of ${review.sha} says changes needed` };
    const sha = review.sha;
    if (head.startsWith(sha))
        return { pass: true, reason: `ready: reviewed at the head ${head.slice(0, 7)}` };
    const after = since(sha);
    if (after === null)
        return {
            pass: false,
            reason: `the review covers ${sha}, which is not in this branch's history`,
        };
    const real = after.filter(
        c => !(c.parents.length === 2 && c.secondParentOnMain && c.strayFiles.length === 0),
    );
    if (real.length > 0)
        return {
            pass: false,
            reason: `the review covers ${sha}, but the head has ${real.length} commit${real.length === 1 ? '' : 's'} since that ${real.length === 1 ? 'is' : 'are'} not a plain merge of main`,
        };
    return { pass: true, reason: `ready: reviewed at ${sha}, only merges of main since` };
}

/** `since` for a local clone: first-parent commits after `sha`, with whether each merge's second parent is on `main`. */
export function gitSince(git, mainRef, head) {
    return sha => {
        let full;
        try {
            full = git('rev-parse', '--verify', '--quiet', `${sha}^{commit}`).trim();
            git('merge-base', '--is-ancestor', full, head);
        } catch (error) {
            /* Recovered: git exits 1 for "not an ancestor" and for an unknown sha, which is the answer null. */
            if (error?.status !== 1) throw error;
            return null;
        }
        const lines = git(
            'rev-list',
            '--first-parent',
            '--parents',
            '--reverse',
            `${full}..${head}`,
        )
            .split('\n')
            .filter(Boolean);
        return lines.map(line => {
            const [commit, ...parents] = line.split(' ');
            const secondParentOnMain = parents.length === 2 && onMain(git, mainRef, parents[1]);
            /* a merge of main holds only what git merges itself: a file added or changed by hand is a real change (GATE-11) */
            return {
                sha: commit,
                parents,
                secondParentOnMain,
                strayFiles: secondParentOnMain ? strayFiles(git, commit) : [],
            };
        });
    };
}

function onMain(git, mainRef, sha) {
    try {
        git('merge-base', '--is-ancestor', sha, mainRef);
        return true;
    } catch (error) {
        /* Recovered: exit 1 is "not on main", the answer false; anything else is a failure. */
        if (error?.status !== 1) throw error;
        return false;
    }
}

async function api(token, url, init) {
    const response = await fetch(url, {
        ...init,
        headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
        },
    });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
    return response;
}

async function fetchComments(token, repo, number) {
    const all = [];
    for (let page = 1; ; page++) {
        const url = `https://api.github.com/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`;
        const batch = await (await api(token, url)).json();
        all.push(
            ...batch.map(c => ({
                id: c.id,
                login: c.user?.login ?? '',
                body: c.body ?? '',
                createdAt: c.created_at,
            })),
        );
        if (batch.length < 100) return all;
    }
}

async function main() {
    const {
        GITHUB_TOKEN: token,
        GITHUB_REPOSITORY: repo,
        GITHUB_REPOSITORY_OWNER: owner,
        PR_NUMBER: number,
    } = process.env;
    if (!token || !repo || !owner || !/^\d+$/.test(number ?? '')) {
        console.error(
            'needs GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER and PR_NUMBER',
        );
        process.exit(2);
    }
    const pull = await (
        await api(token, `https://api.github.com/repos/${repo}/pulls/${number}`)
    ).json();
    const head = pull.head.sha;
    const git = (...args) =>
        execFileSync('git', args, {
            encoding: 'utf8',
            maxBuffer: 256 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
    const post = (state, description) =>
        api(token, `https://api.github.com/repos/${repo}/statuses/${head}`, {
            method: 'POST',
            body: JSON.stringify({ state, context: 'review-gate', description }),
        });
    try {
        const comments = await fetchComments(token, repo, number);
        const result = judge({ comments, owner, head, since: gitSince(git, 'origin/main', head) });
        console.log(`${result.pass ? 'pass' : 'fail'}: ${result.reason}`);
        await post(result.pass ? 'success' : 'failure', result.reason.slice(0, 140));
    } catch (error) {
        /* Reported: the head gets an `error` status, which replaces any earlier success and holds no comment text; the run fails with the cause in its log. */
        await post('error', 'the gate could not run: see the workflow log');
        throw error;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
