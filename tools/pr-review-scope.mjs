#!/usr/bin/env node
/*
 * `node tools/pr-review-scope.mjs <pr>`: what a PR's next review reads
 * (.claude/rules/pull-requests.md, "Two rounds, and only what changed"): the round it would be,
 * the sha our last review covered, and the PR's files whose content changed since. A file that
 * only a merge of `main` changed isn't listed: it's the same on `main`, or the PR's own change to
 * it is the one already read.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REVIEW = /^(?:Review|Re-review) \(lead session\) of ([0-9a-f]{12,40}): /;

/** Our reviews among a PR's comments (oldest first): how many heads they covered, and the last. */
export function reviewsOf(bodies) {
    const shas = bodies.flatMap(body => REVIEW.exec(body)?.[1] ?? []);
    return { rounds: new Set(shas).size, last: shas.at(-1) ?? null };
}

/** The PR's own change to each file between `main` and a head: path to patch, line numbers out. */
export function ownChanges(git, main, head) {
    const base = git('merge-base', main, head).trim();
    const names = git('diff', '--name-only', '--no-renames', '-z', base, head);
    return new Map(
        names
            .split('\0')
            .filter(Boolean)
            .map(file => {
                const patch = git('diff', '--no-renames', '--binary', base, head, '--', file);
                /* the index line and the hunks' places move when main does; the change doesn't */
                const own = patch
                    .split('\n')
                    .filter(l => !l.startsWith('index ') && !/^[ @]/.test(l))
                    .join('\n');
                return [file, own];
            }),
    );
}

/** The files whose own change differs between the reviewed sha and the head. */
export function changedSince(git, main, reviewed, head) {
    const before = ownChanges(git, main, reviewed);
    const now = ownChanges(git, main, head);
    return [...new Set([...before.keys(), ...now.keys()])]
        .filter(file => before.get(file) !== now.get(file))
        .sort();
}

function main(pr) {
    if (!/^\d+$/.test(pr ?? '')) {
        console.error('usage: node tools/pr-review-scope.mjs <pr number>');
        process.exit(2);
    }
    const run = (cmd, ...args) =>
        execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    const git = (...args) => run('git', ...args);
    const { comments, headRefOid } = JSON.parse(
        run('gh', 'pr', 'view', pr, '--json', 'comments,headRefOid'),
    );
    git('fetch', '-q', 'origin', 'main', `pull/${pr}/head`);
    const { rounds, last } = reviewsOf(comments.map(c => c.body));
    if (last === null) {
        console.log(`#${pr} round 1: no review yet, read the whole PR at ${headRefOid}`);
        return;
    }
    const files = changedSince(git, 'origin/main', last, headRefOid);
    if (files.length === 0) {
        console.log(`#${pr}: nothing of its own changed since ${last}: no review`);
        return;
    }
    console.log(
        `#${pr} round ${rounds + 1}${rounds >= 2 ? ' (past the cap: a held high finding only)' : ''}: ` +
            `read these since ${last}, head ${headRefOid}`,
    );
    for (const file of files) console.log(`  ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    main(process.argv[2]);
