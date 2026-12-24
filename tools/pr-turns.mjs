#!/usr/bin/env node
/*
 * `node tools/pr-turns.mjs`: whose turn each open PR is, the lead session's or its author's
 * (.claude/rules/pull-requests.md, "Whose turn it is"). Both sessions write from one GitHub
 * account, so it goes by the comments' literal lines: a request starts "For the lead session:",
 * and only a review line without a "Self-review:" second line answers it.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUEST = /^For the lead session\b/;
const REVIEW = /^(?:Review|Re-review) \(lead session\) of ([0-9a-f]{7,40}): (ready|changes needed)/;

/** The lead's own latest review line and whether a request came after it (comments oldest first). */
function leadState(bodies) {
    let line = null;
    let asked = false;
    for (const body of bodies) {
        const [first = '', second = ''] = body.split(/\r?\n/).filter(l => l.trim() !== '');
        const review = REVIEW.exec(first);
        if (REQUEST.test(first)) asked = true;
        else if (review && !second.startsWith('Self-review:')) {
            line = { sha: review[1], ready: review[2] === 'ready' };
            asked = false;
        }
    }
    return { line, asked };
}

/** `{ turn, why }` for one PR as `gh pr list --json` gives it. */
export function turnOf({ headRefOid, headRefName, mergeStateStatus, comments }) {
    /* the lead's own PRs: its branches start `lead-` */
    if (headRefName.startsWith('lead-')) return { turn: 'lead', why: 'the lead raised it' };
    const { line, asked } = leadState(comments.map(c => c.body));
    if (asked) return { turn: 'lead', why: 'asked, and no review line of the lead since' };
    if (line && !line.ready && !headRefOid.startsWith(line.sha))
        return { turn: 'lead', why: `changed since the lead's "changes needed" of ${line.sha}` };
    if (line && !line.ready) return { turn: 'author', why: "the lead's findings are open" };
    if (mergeStateStatus === 'CLEAN') return { turn: 'author', why: 'CLEAN: merge it if reviewed' };
    return { turn: 'author', why: `not mergeable yet (${mergeStateStatus})` };
}

function main() {
    const fields = 'number,title,headRefOid,headRefName,mergeStateStatus,comments';
    const prs = JSON.parse(
        execFileSync('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', fields], {
            encoding: 'utf8',
            maxBuffer: 256 * 1024 * 1024,
        }),
    );
    for (const turn of ['lead', 'author']) {
        const rows = prs.map(pr => ({ pr, ...turnOf(pr) })).filter(row => row.turn === turn);
        console.log(
            `${turn === 'lead' ? "The lead session's" : "The author's"} turn: ${rows.length}`,
        );
        for (const { pr, why } of rows) console.log(`  #${pr.number} ${why} | ${pr.title}`);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
