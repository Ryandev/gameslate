import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';

/*
 * Every machine setting the repo's code reads is listed in `.env.local.example`, so the next
 * person (or agent) can set it up from that file alone. Why: gameslate-n64's tests read about 40
 * variables (BK_ROM, CVLOD_SNAPSHOTS, D64_LUMPS…) while its README named 8, and it had no example
 * file (2026-12-12).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
/* read by name, never set on a machine */
const NOT_MACHINE_SETTINGS = new Set([
    'PATH',
    'HOME',
    'CI',
    /* tools/check-and-commit.mjs sets it for the pre-commit hook it starts */
    'GAMESLATE_CHECKED_TREE',
]);
const READS = [
    /\bprocess\.env\.([A-Z][A-Z0-9_]*)/g,
    /\bprocess\.env\[\s*'([A-Z][A-Z0-9_]*)'\s*\]/g,
    /\b(?:find|require)LocalEnv\(\s*'([A-Z][A-Z0-9_]*)'/g,
];

/** The variables a file's code reads by name. */
export function envReads(text: string): string[] {
    return READS.flatMap(re => [...text.matchAll(re)].flatMap(m => (m[1] ? [m[1]] : [])));
}

function trackedCode(): string[] {
    return (
        execFileSync('git', ['ls-files', 'plugin', 'tools'], { cwd: ROOT, encoding: 'utf8' })
            .split('\n')
            .filter(f => /\.(ts|mts|mjs|js)$/.test(f) && !f.endsWith('.d.mts'))
            /* this file's own examples aren't reads */
            .filter(f => f !== 'plugin/env-example.test.ts')
    );
}

describe('.env.local.example', () => {
    it('reads names the ways the code does', () => {
        const code = [
            "describe.runIf(process.env.DEMO_ROM)('x', () => {});",
            "const dir = process.env['DEMO_SNAPSHOTS'];",
            "requireLocalEnv('DEMO_DECOMP', 'the decomp');",
            'process.env[name];',
        ].join('\n');
        expect(envReads(code)).toEqual(['DEMO_ROM', 'DEMO_SNAPSHOTS', 'DEMO_DECOMP']);
    });

    it('lists every variable the tracked code reads', () => {
        const listed = parseEnv(fs.readFileSync(path.join(ROOT, '.env.local.example'), 'utf8'));
        const unlisted = trackedCode().flatMap(file =>
            envReads(fs.readFileSync(path.join(ROOT, file), 'utf8'))
                .filter(name => !NOT_MACHINE_SETTINGS.has(name) && !(name in listed))
                .map(name => `${file}: ${name}`),
        );
        expect(unlisted).toEqual([]);
    });
});
