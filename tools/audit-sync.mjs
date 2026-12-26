#!/usr/bin/env node
/*
 * The nightly audit's planning step (.github/workflows/audit.yml, job "audit", a read-only
 * token): reads what `yarn audit:deps --json` left in files, asks gh for the open issues, and
 * writes `planActions`' answer as files under <out dir>/plan, with the audit's exit code in
 * <out dir>/exit (2 when the audit's files can't be trusted: `loadRun`). Only the Actions bot's
 * issues are read as the tracker's own. The workflow's second job applies those files with gh; it checks out and runs
 * nothing of the repo's. Text goes to files, never a shell line.
 *
 *   node tools/audit-sync.mjs <exit code> <stdout file> <stderr file> <out dir>
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planActions, SKILL, writePlan } from './audit-issues.mjs';

/* The open issue list is read whole: more than the default 1 MiB of bodies is normal. */
const MAX_BUFFER = 256 * 1024 * 1024;
const LIST_LIMIT = 500;

const gh = args => {
    const r = spawnSync('gh', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
        maxBuffer: MAX_BUFFER,
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} exited ${r.status}`);
    return r.stdout;
};

const readOr = (file, fallback) => {
    try {
        return readFileSync(file, 'utf8');
    } catch {
        // a file the audit step never wrote is the audit not having run; the caller says so
        return fallback;
    }
};

const isArrays = (report, names) =>
    typeof report === 'object' && report !== null && names.every(n => Array.isArray(report[n]));

/**
 * What the audit step left, as the run the plan reads. Anything but a clean 0 or 1 with a report
 * it can read is exit 2 (couldn't tell): an install that failed, an exit it never gives, output
 * that isn't the JSON. The audit's real stderr rides along as the reason.
 */
export function loadRun(exitText, outFile, errFile) {
    const stderr = readOr(errFile, '');
    const exit = Number(exitText);
    const couldnt = why => ({ exit: 2, error: `${why}${stderr ? `: ${stderr}` : ''}` });
    if (exitText === undefined || exitText.trim() === '' || !Number.isInteger(exit))
        return couldnt('the audit left no exit code');
    if (exit === 2) return { exit, error: stderr };
    if (exit !== 0 && exit !== 1) return couldnt(`the audit exited ${exit}, which it never does`);
    let report;
    try {
        report = JSON.parse(readFileSync(outFile, 'utf8'));
    } catch (e) {
        // unreadable or empty output is the audit not telling, never a pass
        return couldnt(
            `the audit's output could not be read (${e instanceof Error ? e.message : e})`,
        );
    }
    if (!isArrays(report, ['failing', 'licences', 'expired', 'accepted', 'listed']))
        return couldnt("the audit's output is not the report it prints");
    return { exit, report };
}

function main() {
    const [exitText, outFile, errFile, dir] = process.argv.slice(2);
    if (!outFile || !errFile || !dir)
        throw new Error('usage: audit-sync <exit code> <stdout file> <stderr file> <out dir>');
    const run = loadRun(exitText, outFile, errFile);
    const openIssues = JSON.parse(
        gh([
            'issue',
            'list',
            '--state',
            'open',
            '--limit',
            String(LIST_LIMIT),
            '--json',
            'number,title,body,author',
        ]),
    );
    // gh cuts the list at the limit without a word: past it, an issue could be missed and opened twice
    if (openIssues.length >= LIST_LIMIT)
        throw new Error(`${openIssues.length} open issues: the list may be cut at ${LIST_LIMIT}`);
    const actions = planActions({ run, openIssues, hasSkill: existsSync(SKILL) });
    mkdirSync(dir, { recursive: true });
    writePlan(actions, {
        dir,
        write: (file, text) => {
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, text);
        },
    });
    writeFileSync(path.join(dir, 'exit'), String(run.exit));
    console.log(`audit-sync: ${actions.length} action(s) planned`);
    for (const a of actions) console.log(`  ${a.kind} ${a.title}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
