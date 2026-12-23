import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initPlugin } from '../packages/sdk/build/init-plugin.mjs';
import { SDK_API } from '../packages/sdk/src/index.js';
import { applyPlan, planRepo } from '../tools/plugin-claude-sync.mjs';

/* The build skill is a short SKILL.md and files beside it, each read only when it applies (#322).
 * Why: as one file it was 395 KB, all of it in an agent's context before any work started. */

const TEMPLATE = path.resolve(import.meta.dirname, '../packages/sdk/template');
const SKILL_DIR = 'skills/build-gameslate-plugin';
const read = (file: string) => fs.readFileSync(path.join(TEMPLATE, 'claude', file), 'utf8');
const sideFiles = fs
    .readdirSync(path.join(TEMPLATE, 'claude', SKILL_DIR))
    .filter(f => f !== 'SKILL.md')
    .sort();

/* what SKILL.md costs every agent, and what one side file costs the agent that needs it */
const SKILL_MAX_BYTES = 40_000;
const SIDE_MAX_BYTES = 60_000;

describe('the build skill', () => {
    it('keeps SKILL.md short', () => {
        expect(Buffer.byteLength(read(`${SKILL_DIR}/SKILL.md`))).toBeLessThan(SKILL_MAX_BYTES);
    });

    it.each(sideFiles)('%s is small enough to read whole', file => {
        expect(Buffer.byteLength(read(`${SKILL_DIR}/${file}`))).toBeLessThan(SIDE_MAX_BYTES);
    });

    it('says when to read each file beside it, in a line each, and names no other', () => {
        const listed = [...read(`${SKILL_DIR}/SKILL.md`).matchAll(/^- `([\w-]+\.md)`: Read .+$/gm)]
            .map(m => m[1])
            .sort();

        expect(listed).toEqual(sideFiles);
    });

    it('reaches a new plugin repo, every file of it', () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
        const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
        initPlugin({ ...opts, dir, id: 'p' });
        for (const file of sideFiles)
            expect(fs.readFileSync(path.join(dir, '.claude', SKILL_DIR, file), 'utf8')).toBe(
                read(`${SKILL_DIR}/${file}`),
            );
    });

    it('is synced to a repo that has only the old single file', () => {
        const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sync-'));
        fs.mkdirSync(path.join(repo, SKILL_DIR), { recursive: true });
        fs.writeFileSync(path.join(repo, SKILL_DIR, 'SKILL.md'), 'old');
        const tpl = path.join(TEMPLATE, 'claude');
        const written = applyPlan(
            tpl,
            repo,
            planRepo(tpl, repo, () => ['old']),
        );
        expect(written).toEqual(
            expect.arrayContaining(['SKILL.md', ...sideFiles].map(f => path.join(SKILL_DIR, f))),
        );
    });
});
