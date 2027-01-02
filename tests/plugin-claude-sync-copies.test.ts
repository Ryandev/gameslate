import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPANION_FILES, CORE_COPIES, FILLED_COPIES } from '../tools/plugin-core-copies.mjs';
import {
    copiesPart,
    driftLines,
    filledPart,
    syncRepo,
    targetRepos,
} from '../tools/plugin-claude-sync.mjs';
import { warnIfOutOfStep } from '../tools/release-plugins.mjs';

/* the core's own copies, what moves with them, and which folder (#658) */

const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
};
const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), 'utf8');
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-copies-'));
const ROOT = path.resolve(import.meta.dirname, '..');

const copies: Array<[string, string]> = [
    ['tools/a.mjs', 'tools/a.mjs'],
    ['plugin/b.test.ts', 'tests/b.test.ts'],
];

/* a core folder holding both files, and a plugin repo with `repoFiles`; the core's `a` once read a1 */
function fixture(repoFiles: Record<string, string>) {
    const core = mk();
    write(core, 'tools/a.mjs', 'a2');
    write(core, 'tests/b.test.ts', 'b2');
    const repo = path.join(mk(), 'mabelguide-x');
    write(repo, 'plugin/manifest.json', '{}');
    for (const [file, text] of Object.entries(repoFiles)) write(repo, file, text);
    const earlierOf = (f: string) => (f === 'tools/a.mjs' ? ['a1'] : []);
    const parts = [copiesPart({ base: core, copies, earlierOf })];
    const run = (doWrite: boolean) =>
        syncRepo({
            repo,
            templateDir: mk(),
            parts,
            earlierOf: () => [],
            write: doWrite,
            commit: undefined,
        });
    return { repo, run };
}

describe('plugin-claude-sync: the core copies', () => {
    it('PCSYNC-08: replaces an older copy, writes a missing one, leaves an edited one', () => {
        const { repo, run } = fixture({ 'tools/a.mjs': 'a1', 'plugin/b.test.ts': 'mine' });
        expect(run(false).lines).toEqual([
            'mabelguide-x: tools/a.mjs older',
            'mabelguide-x: plugin/b.test.ts edited',
        ]);
        run(true);
        expect(read(repo, 'tools/a.mjs')).toBe('a2');
        expect(read(repo, 'plugin/b.test.ts')).toBe('mine');
        const missing = fixture({});
        missing.run(true);
        expect(read(missing.repo, 'plugin/b.test.ts')).toBe('b2');
        expect(read(missing.repo, 'tools/a.mjs')).toBe('a2');
    });

    it('PCSYNC-08: the sdk template tests read the same table, with no list of their own', () => {
        const host = path.join(ROOT, 'packages/sdk/src/host');
        for (const file of ['template.test.ts', 'template-scaffold.test.ts'])
            expect(read(host, file)).toContain('CORE_COPIES');
        expect(read(host, 'template.test.ts')).not.toContain("'tools/identity-check.mjs',");
        expect(CORE_COPIES.length).toBeGreaterThan(20);
        for (const [, core] of CORE_COPIES) expect(fs.existsSync(path.join(ROOT, core))).toBe(true);
    });

    it("PCSYNC-14: the release workflow follows the same rule, with the plugin's id filled in", () => {
        const templateDir = mk();
        write(templateDir, 'w.yml', 'new {{id}} {{id}}');
        const go = (copy?: string) => {
            const repo = path.join(mk(), 'mabelguide-x');
            write(repo, 'plugin/manifest.json', '{"id":"demo"}');
            if (copy !== undefined) write(repo, '.github/w.yml', copy);
            const { lines } = syncRepo({
                repo,
                templateDir,
                parts: [filledPart([['.github/w.yml', 'w.yml']])],
                earlierOf: () => ['old {{id}}'],
                write: true,
            });
            return { lines, now: read(repo, '.github/w.yml') };
        };
        expect(go()).toEqual({
            lines: ['mabelguide-x: .github/w.yml missing (updated)'],
            now: 'new demo demo',
        });
        expect(go('old demo').now).toBe('new demo demo');
        expect(go('new demo demo').lines).toEqual([]);
        expect(go('old demo, and a step of its own')).toEqual({
            lines: ['mabelguide-x: .github/w.yml edited'],
            now: 'old demo, and a step of its own',
        });
        const template = path.join(ROOT, 'packages/sdk/template');
        for (const [, file] of FILLED_COPIES)
            expect(read(template, file).match(/\{\{(?!id\}\})\w+/g)).toBeNull();
    });

    it("PCSYNC-09: names the template's line a companion lacks, and writes nothing", () => {
        const templateDir = mk();
        write(
            templateDir,
            'mailmap',
            '# a comment\n{{declaredIdentity}}\nClaude <noreply@anthropic.com>\n',
        );
        write(
            templateDir,
            'githooks/pre-commit',
            '#!/bin/sh\nnode tools/identity-check.mjs ident || exit 1\n',
        );
        const repo = path.join(mk(), 'mabelguide-x');
        write(repo, '.mailmap', 'Ryan <r@example.com>\n');
        const companions: Array<[string, string]> = [
            ['.mailmap', 'mailmap'],
            ['.githooks/pre-commit', 'githooks/pre-commit'],
        ];
        expect(driftLines({ repo, templateDir, companions })).toEqual([
            "mabelguide-x: .mailmap lacks the template's line: Claude <noreply@anthropic.com>",
            'mabelguide-x: .githooks/pre-commit missing (the template has it)',
        ]);
        expect(read(repo, '.mailmap')).toBe('Ryan <r@example.com>\n');
        write(repo, '.mailmap', 'Ryan <r@example.com>\nClaude <noreply@anthropic.com>\n');
        write(repo, '.githooks/pre-commit', 'x\nnode tools/identity-check.mjs ident || exit 1\n');
        expect(driftLines({ repo, templateDir, companions })).toEqual([]);
    });

    it("PCSYNC-15: a repo's ci.yml is a companion: an older one is named, a current one and one with a line of its own are not", () => {
        const template = path.join(ROOT, 'packages/sdk/template');
        const ci = COMPANION_FILES.filter(([file]) => file === '.github/workflows/ci.yml');
        expect(ci).toEqual([['.github/workflows/ci.yml', 'github/workflows/ci.yml']]);
        expect(CORE_COPIES.map(([file]) => file)).not.toContain('.github/workflows/ci.yml');
        expect(FILLED_COPIES.map(([file]) => file)).not.toContain('.github/workflows/ci.yml');
        const current = read(template, 'github/workflows/ci.yml');
        const nodeLine = "node-version: '24'";
        expect(current).toContain(nodeLine);
        const drift = (name: string, text: string) => {
            const repo = path.join(mk(), name);
            write(repo, '.github/workflows/ci.yml', text);
            return driftLines({ repo, templateDir: template, companions: ci });
        };
        expect(drift('mabelguide-current', current)).toEqual([]);
        expect(drift('mabelguide-own', `${current}      - run: yarn own:step\n`)).toEqual([]);
        expect(drift('mabelguide-old', current.replace(nodeLine, "node-version: '22'"))).toEqual([
            `mabelguide-old: .github/workflows/ci.yml lacks the template's line: ${nodeLine}`,
        ]);
    });

    it('PCSYNC-09: a companion that lacks a line makes the repo out of step', () => {
        const templateDir = mk();
        write(templateDir, 'mailmap', 'Claude <noreply@anthropic.com>\n');
        const repo = path.join(mk(), 'mabelguide-x');
        write(repo, 'plugin/manifest.json', '{}');
        write(repo, '.mailmap', 'nobody\n');
        const result = syncRepo({
            repo,
            templateDir,
            parts: [],
            earlierOf: () => [],
            write: true,
            commit: undefined,
            companions: [['.mailmap', 'mailmap']],
        });
        expect(result.stale).toBe(1);
        expect(read(repo, '.mailmap')).toBe('nobody\n');
    });

    it("TEMPLATE-27: a repo's standing lists sit in its own held-marks.ts, so a sync keeps them and brings the tests up to date", () => {
        const template = path.join(ROOT, 'packages/sdk/template');
        const held = read(template, 'plugin/held-marks.ts');
        expect(held).toContain('GAMES_WITHOUT_CAVEATS');
        expect(held).toContain('MARKS_NOT_HELD_YET');
        for (const file of ['plugin/caveats.test.ts', 'plugin/marks-held.test.ts']) {
            const text = read(template, file);
            expect(text).not.toMatch(
                /(?:const|let)\s+(?:GAMES_WITHOUT_CAVEATS|MARKS_NOT_HELD_YET)\b/,
            );
            expect(text).toContain("from './held-marks.js'");
        }
        const filled = held
            .replace(/(GAMES_WITHOUT_CAVEATS[^\n]*\[\n)/, "$1    'old-game',\n")
            .replace(/(MARKS_NOT_HELD_YET[^\n]*\[\n)/, "$1    'old-pack',\n");
        expect(filled).not.toBe(held);
        const repo = path.join(mk(), 'mabelguide-x');
        write(repo, 'plugin/manifest.json', '{}');
        write(repo, 'plugin/held-marks.ts', filled);
        const tests = CORE_COPIES.filter(([file]) =>
            ['plugin/caveats.test.ts', 'plugin/marks-held.test.ts'].includes(file),
        );
        expect(tests).toHaveLength(2);
        const result = syncRepo({
            repo,
            templateDir: template,
            parts: [copiesPart({ base: ROOT, copies: tests, earlierOf: () => [] })],
            earlierOf: () => [],
            write: true,
            commit: undefined,
            companions: [['plugin/held-marks.ts', 'plugin/held-marks.ts']],
        });
        expect(read(repo, 'plugin/held-marks.ts')).toBe(filled);
        for (const [file, core] of tests) expect(read(repo, file)).toBe(read(ROOT, core));
        expect(result.lines.filter(l => l.includes('held-marks'))).toEqual([]);
        expect(result.stale).toBe(0);
    });

    it('PCSYNC-10: --repo names the folders to sync, a worktree included, and refuses a non-plugin', () => {
        const repo = path.join(mk(), 'mabelguide-x-wt');
        write(repo, 'plugin/manifest.json', '{}');
        write(repo, '.git', 'gitdir: /elsewhere');
        const discovered = () => ['found'];
        expect(targetRepos(['--repo', repo], discovered)).toEqual([repo]);
        expect(targetRepos([], discovered)).toEqual(['found']);
        expect(() => targetRepos(['--repo', mk()], discovered)).toThrow(/no plugin\/manifest.json/);
        expect(() => targetRepos(['--repo'], discovered)).toThrow('--repo needs a value');
    });

    it('PCSYNC-11: a release says which repos are out of step and how to update them, and goes on', () => {
        const logs: string[] = [];
        const calls: string[][] = [];
        const run = (cmd: string, args: string[]) => {
            calls.push([cmd, ...args]);
            return { status: 1, stdout: 'mabelguide-x: tools/a.mjs older\n', stderr: '' };
        };
        warnIfOutOfStep([{ dir: '/home/user/src/mabelguide-x' }], {
            run,
            log: (l: string) => void logs.push(l),
            coreDir: '/home/user/src/mabelguide',
        });
        expect(calls).toEqual([
            ['node', 'tools/plugin-claude-sync.mjs', '--repo', '/home/user/src/mabelguide-x'],
        ]);
        expect(logs).toHaveLength(1);
        expect(logs[0]).toContain('mabelguide-x: tools/a.mjs older');
        expect(logs[0]).toContain('yarn plugins:claude --write');
        const quiet: string[] = [];
        warnIfOutOfStep([{ dir: '/d' }], {
            run: () => ({ status: 0, stdout: '', stderr: '' }),
            log: (l: string) => void quiet.push(l),
            coreDir: '/c',
        });
        expect(quiet).toEqual([]);
    });
});
