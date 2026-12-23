#!/usr/bin/env node
/*
 * The nightly audit's planning step (.github/workflows/audit.yml, job "audit", a read-only
 * token): reads what `yarn audit:deps --json` left in files, asks gh for the open issues, and
 * writes `planActions`' answer as files under <out dir>/plan, with the audit's exit code in
 * <out dir>/exit. The workflow's second job applies those files with gh; it checks out and runs
 * nothing of the repo's. Text goes to files, never a shell line.
 *
 *   node tools/audit-sync.mjs <exit code> <stdout file> <stderr file> <out dir>
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planActions, writePlan } from './audit-issues.mjs';

const gh = args => {
    const r = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} exited ${r.status}`);
    return r.stdout;
};

function main() {
    const [exitText, outFile, errFile, dir] = process.argv.slice(2);
    const exit = Number(exitText);
    if (!Number.isInteger(exit) || !outFile || !errFile || !dir)
        throw new Error('usage: audit-sync <exit code> <stdout file> <stderr file> <out dir>');
    const run =
        exit === 2
            ? { exit, error: readFileSync(errFile, 'utf8') }
            : { exit, report: JSON.parse(readFileSync(outFile, 'utf8')) };
    const openIssues = JSON.parse(
        gh(['issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,body']),
    );
    const actions = planActions({ run, openIssues });
    writePlan(actions, {
        dir,
        write: (file, text) => {
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, text);
        },
    });
    writeFileSync(path.join(dir, 'exit'), String(exit));
    console.log(`audit-sync: ${actions.length} action(s) planned`);
    for (const a of actions) console.log(`  ${a.kind} ${a.title}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
