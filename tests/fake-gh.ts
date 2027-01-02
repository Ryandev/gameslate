import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';
import { z } from 'zod';

/** The Actions bot as `gh issue list --json author` names it (read from gh 2.45 on 2027-01-02). */
export const ACTIONS_BOT = { login: 'app/github-actions', is_bot: true };

/**
 * Runs a workflow step's script with a `gh` that logs what it was asked, and answers a list with `list`, through
 * its --jq. Asked for an app's issues (`--app`) it answers none, as the real one did with two of the Actions
 * bot's open (#1601): a fake that ignored the flag had agreed with the script for weeks.
 */
export function runWithGh(script: string, env: Record<string, string>, list: object[]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-fake-gh-'));
    try {
        fs.writeFileSync(
            path.join(dir, 'gh'),
            `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[1] === 'list') {
    const jq = args[args.indexOf('--jq') + 1];
    /* a field that isn't asked for isn't there */
    const fields = args[args.indexOf('--json') + 1].split(',');
    const all = args.includes('--app') ? [] : JSON.parse(process.env.LIST);
    const list = all.map(o => Object.fromEntries(fields.map(f => [f, o[f]])));
    const r = require('node:child_process').spawnSync('jq', ['-r', jq], { input: JSON.stringify(list), encoding: 'utf8' });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    process.exit(r.status);
}
fs.appendFileSync('calls', JSON.stringify(args) + '\\n');
`,
            { mode: 0o755 },
        );
        const ran = spawnSync('bash', ['-e', '-c', script], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                ...process.env,
                ...env,
                PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`,
                LIST: JSON.stringify(list),
                GITHUB_OUTPUT: path.join(dir, 'output'),
            },
        });
        expect(ran.stderr).toBe('');
        expect(ran.status).toBe(0);
        const read = (name: string) => {
            const file = path.join(dir, name);
            return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
        };
        const calls = read('calls').split('\n').filter(Boolean);
        return {
            calls: calls.map(line => z.array(z.string()).parse(JSON.parse(line))),
            output: read('output'),
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}
