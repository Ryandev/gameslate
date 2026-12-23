#!/usr/bin/env node
/*
 * The nightly audit's last step (.github/workflows/audit.yml): reads what `yarn audit:deps --json`
 * left in files, asks gh for the open issues, and runs `planActions`' answer with the workflow's
 * token. Text goes to gh through files, never a shell line.
 *
 *   node tools/audit-sync.mjs <exit code> <stdout file> <stderr file>
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeActions, planActions } from './audit-issues.mjs';

const gh = args => {
    const r = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} exited ${r.status}`);
    return r.stdout;
};

function main() {
    const [exitText, outFile, errFile] = process.argv.slice(2);
    const exit = Number(exitText);
    if (!Number.isInteger(exit) || !outFile || !errFile)
        throw new Error('usage: audit-sync <exit code> <stdout file> <stderr file>');
    const run =
        exit === 2
            ? { exit, error: readFileSync(errFile, 'utf8') }
            : { exit, report: JSON.parse(readFileSync(outFile, 'utf8')) };
    const openIssues = JSON.parse(
        gh(['issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,body']),
    );
    const actions = planActions({ run, openIssues });
    const dir = mkdtempSync(path.join(tmpdir(), 'audit-sync-'));
    let n = 0;
    executeActions(actions, {
        gh,
        bodyFile: text => {
            n += 1;
            const file = path.join(dir, `text-${n}.txt`);
            writeFileSync(file, text);
            return file;
        },
    });
    console.log(`audit-sync: ${actions.length} action(s)`);
    for (const a of actions) console.log(`  ${a.kind} ${a.title}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
