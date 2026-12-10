import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPlan, classify, planRepo } from '../tools/plugin-claude-sync.mjs';

const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
};

describe('plugin-claude-sync', () => {
    it.each([
        ['same', 'v3', 'v3'],
        ['missing', 'v3', undefined],
        ['older', 'v3', 'v1'],
        ['edited', 'v3', 'mine'],
    ] as const)('calls a copy %s', (state, template, copy) => {
        expect(classify(template, copy, ['v1', 'v2'])).toBe(state);
    });

    it('updates older and missing copies, and never overwrites an edited one', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-claude-'));
        const tpl = path.join(root, 'template');
        const repo = path.join(root, 'repo');
        write(tpl, 'skills/a/SKILL.md', 'a3');
        write(tpl, 'skills/b/SKILL.md', 'b3');
        write(tpl, 'agents/c.md', 'c1');
        write(repo, 'skills/a/SKILL.md', 'a1');
        write(repo, 'skills/b/SKILL.md', 'b-local');
        const earlier = { 'skills/a/SKILL.md': ['a1', 'a2'], 'skills/b/SKILL.md': ['b1'] };
        const plan = planRepo(tpl, repo, f => earlier[f as keyof typeof earlier] ?? []);
        expect(plan).toEqual([
            { file: 'agents/c.md', state: 'missing' },
            { file: 'skills/a/SKILL.md', state: 'older' },
            { file: 'skills/b/SKILL.md', state: 'edited' },
        ]);
        expect(applyPlan(tpl, repo, plan)).toEqual(['agents/c.md', 'skills/a/SKILL.md']);
        const read = (f: string) => fs.readFileSync(path.join(repo, f), 'utf8');
        expect([read('agents/c.md'), read('skills/a/SKILL.md'), read('skills/b/SKILL.md')]).toEqual(
            ['c1', 'a3', 'b-local'],
        );
    });
});
