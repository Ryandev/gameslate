import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

/*
 * Every workflow step that downloads the browsers has a time limit. It takes about half a minute;
 * on 2026-12-29 one hung for 25 minutes on main, and GitHub's own limit is six hours.
 */

const FOLDER = path.join(import.meta.dirname, '..', '.github', 'workflows');
const LIMIT_MINUTES = 5;

const Workflow = z.object({
    jobs: z.record(
        z.string(),
        z.object({
            steps: z
                .array(
                    z.object({
                        run: z.string().optional(),
                        'timeout-minutes': z.number().optional(),
                    }),
                )
                .default([]),
        }),
    ),
});

const installs = fs
    .readdirSync(FOLDER)
    .filter(name => name.endsWith('.yml'))
    .flatMap(name => {
        const { jobs } = Workflow.parse(parse(fs.readFileSync(path.join(FOLDER, name), 'utf8')));
        return Object.entries(jobs).flatMap(([job, { steps }]) =>
            steps
                .filter(step => step.run?.includes('playwright install'))
                .map(step => ({
                    where: `${name}, ${job}`,
                    run: step.run ?? '',
                    limit: step['timeout-minutes'],
                })),
        );
    });

describe('a browser download in a workflow', () => {
    it('is found in the workflows that open one', () => {
        expect(installs.length).toBeGreaterThanOrEqual(4);
    });

    it.each(installs)('stops after a few minutes instead of hanging: $where', ({ limit }) => {
        expect(limit).toBe(LIMIT_MINUTES);
    });

    /* Ubuntu's package mirror stalled runs twice in a night (#1005). Chromium's libraries are in
     * GitHub's image; WebKit's are not */
    it.each(installs)('fetches system packages for WebKit alone: $where', ({ run }) => {
        const lines = run.split('\n').filter(line => line.includes('--with-deps'));
        for (const line of lines) expect(line).toMatch(/\bwebkit\b/);
    });
});
