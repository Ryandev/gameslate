#!/usr/bin/env node
/*
 * `node tools/stray-merge-check.mjs <main> <head> [<repo dir>]` (docs/specs/stray-merge.md, #321):
 * fails when a merge commit on a PR's branch changed a file by hand that git did not leave in
 * conflict. `git show --remerge-diff` lists what a merge holds beyond the merge git would make
 * itself; a conflicted file listed there is ordinary settling, any other is a file put back (or
 * changed) by whoever made the merge, as on 2026-12-23 when two merges of `main` held 31 and 32
 * files at an older state with no conflict. It needs the whole history (CI's `fetch-depth: 0`).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A NUL-separated list, without its empty tail. */
const names = out => out.split('\0').filter(Boolean);

/** The files `git merge-tree` leaves in conflict when it merges a merge commit's two parents. */
export function conflictedFiles(git, merge) {
    const [first, second, ...more] = git('rev-list', '--parents', '-n', '1', merge)
        .trim()
        .split(' ')
        .slice(1);
    if (!first || !second || more.length > 0)
        throw new Error(`${merge} is not a merge of two parents: the check reads those only`);
    let out;
    try {
        out = git('merge-tree', '--write-tree', '--name-only', '-z', first, second);
    } catch (error) {
        /* exit 1 is "conflicts", and the output still names them; anything else is a failure */
        if (error?.status !== 1 || typeof error.stdout !== 'string') throw error;
        out = error.stdout;
    }
    /* the tree id, the conflicted names, an empty field, then git's messages */
    const fields = out.split('\0').slice(1);
    const end = fields.indexOf('');
    return new Set(end === -1 ? fields : fields.slice(0, end));
}

/** The files a merge changed by hand beyond its conflicts, sorted. */
export function strayFiles(git, merge) {
    const conflicted = conflictedFiles(git, merge);
    const edited = names(git('show', '--remerge-diff', '--name-only', '--format=', '-z', merge));
    return [...new Set(edited)].filter(file => !conflicted.has(file)).sort();
}

/** Each merge on the branch since it left `main`, oldest first, with the files it holds by hand. */
export function strayMerges(git, main, head) {
    if (git('rev-parse', '--is-shallow-repository').trim() === 'true')
        throw new Error('the history is shallow: fetch all of it (fetch-depth: 0) and run again');
    const merges = git('rev-list', '--merges', '--reverse', `${main}..${head}`)
        .split('\n')
        .filter(Boolean);
    return merges
        .map(merge => ({ merge, files: strayFiles(git, merge) }))
        .filter(({ files }) => files.length > 0);
}

/** The refusal's text: the merges, their files and the fix. */
export function describe(found) {
    return [
        ...found.flatMap(({ merge, files }) => [
            `merge ${merge} changed files by hand that git merged without a conflict:`,
            ...files.map(file => `  ${file}`),
        ]),
        "Fix: go back to the merge's first parent and merge main again (`git reset --hard <merge>^1`",
        'then `git merge origin/main`), settling only the conflicts git reports. A change the merge',
        'needs beyond them goes in its own commit after it.',
    ].join('\n');
}

function main(mainRef, head, dir = '.') {
    if (!mainRef || !head) {
        console.error('usage: node tools/stray-merge-check.mjs <main> <head> [<repo dir>]');
        process.exit(2);
    }
    const git = (...args) =>
        execFileSync('git', ['-C', dir, ...args], {
            encoding: 'utf8',
            maxBuffer: 256 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
    const found = strayMerges(git, mainRef, head);
    if (found.length === 0) {
        console.log(`no merge in ${mainRef}..${head} changed a file by hand`);
        return;
    }
    console.error(describe(found));
    process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    main(...process.argv.slice(2, 5));
