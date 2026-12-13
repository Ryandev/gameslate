import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The GitHub workflows' supply chain (security audit 2026-12-12, L8): every action pinned to a
 * commit, a read-only token by default, and write access only for a job that installs and runs
 * nothing of the repo's. The same file is the core's `tests/workflow-pins.test.ts` and the plugin
 * template's `plugin/workflow-pins.test.ts`; the template test fails when they differ.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORKFLOWS = path.join(ROOT, '.github/workflows');

const workflows = fs
    .readdirSync(WORKFLOWS)
    .filter(name => name.endsWith('.yml'))
    .map(name => ({ name, text: fs.readFileSync(path.join(WORKFLOWS, name), 'utf8') }));

/** A workflow's jobs, by name: each job's lines, from `  <name>:` to the next job. */
export function jobsOf(text: string): Map<string, string> {
    const lines = text.split('\n');
    const start = lines.indexOf('jobs:');
    const jobs = new Map<string, string>();
    let name = '';
    for (const line of lines.slice(start + 1)) {
        const job = /^ {2}([\w-]+):$/.exec(line);
        if (job?.[1]) name = job[1];
        else if (/^\S/.test(line)) break;
        else if (name) jobs.set(name, `${jobs.get(name) ?? ''}${line}\n`);
    }
    return jobs;
}

/** Each `uses:` reference that isn't `owner/repo[/path]@<commit> # <tag>`. */
export function unpinnedActions(text: string): string[] {
    return [...text.matchAll(/^\s*(?:- )?uses:\s*(.*)$/gm)]
        .map(m => m[1] ?? '')
        .filter(ref => !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d[\w.-]*$/.test(ref));
}

describe("this repo's workflows", () => {
    it('has workflows to check', () => {
        expect(workflows.map(w => w.name)).toEqual(expect.arrayContaining(['ci.yml']));
    });

    it.each(workflows)('$name pins every action to a commit, its tag beside it', ({ text }) => {
        expect(text).toMatch(/uses:/);
        expect(unpinnedActions(text)).toEqual([]);
    });

    it.each(workflows)('$name gives its jobs a read-only token unless one asks', ({ text }) => {
        expect(text).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
    });

    it.each(workflows)(
        '$name lets only a job that installs and checks out nothing write',
        ({ text }) => {
            const jobs = jobsOf(text);
            expect(jobs.size).toBeGreaterThan(0);
            for (const [name, job] of jobs) {
                if (!/:\s*write\b/.test(job)) continue;
                expect({ name, job }).not.toMatchObject({
                    job: expect.stringMatching(/actions\/checkout@|\b(yarn|npm|npx|corepack)\b/),
                });
            }
        },
    );

    it('has Dependabot propose new action commits', () => {
        const config = fs.readFileSync(path.join(ROOT, '.github/dependabot.yml'), 'utf8');
        expect(config).toMatch(/- package-ecosystem: github-actions\n\s+directory: \/\n/);
    });
});

describe('the workflow checks', () => {
    it('catch a tag, a branch or a short commit', () => {
        const pinned = `uses: actions/checkout@${'a'.repeat(40)} # v7.0.1`;
        expect(unpinnedActions(`      - ${pinned}\n`)).toEqual([]);
        expect(
            unpinnedActions(
                [
                    '      - uses: actions/checkout@v7',
                    '        uses: actions/setup-node@main',
                    `      - uses: actions/cache@${'a'.repeat(12)} # v4`,
                    `      - uses: actions/cache@${'a'.repeat(40)}`,
                ].join('\n'),
            ),
        ).toHaveLength(4);
    });

    it('read each job apart', () => {
        const text = 'on: push\njobs:\n  a:\n    steps: []\n  b-c:\n    steps:\n      - run: x\n';
        expect([...jobsOf(text)]).toEqual([
            ['a', '    steps: []\n'],
            ['b-c', '    steps:\n      - run: x\n\n'],
        ]);
    });
});
