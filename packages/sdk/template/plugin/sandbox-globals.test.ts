import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Plugin code runs in the core's QuickJS sandbox, which has no TextDecoder or TextEncoder:
 * decode with shared/utf8.ts. Vitest runs on Node, which has both, so only a real job shows the
 * mistake. Why: on 2026-12-10 gameslate-shipofharkinian's cartridge icons passed every test
 * and failed their first sandboxed run on `new TextDecoder()`. Decode UTF-8 by hand (the sdk
 * skill, "No TextDecoder"), and run a real job before release: `gameslate extract-assets`.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const NODE_ONLY = /\bnew Text(De|En)coder\b/;
/* comments may name them (utf8.ts says what it stands in for) */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('plugin code the sandbox runs', () => {
    it('uses no TextDecoder or TextEncoder', () => {
        const files = execFileSync('git', ['ls-files', 'plugin/*.ts'], {
            cwd: ROOT,
            encoding: 'utf8',
        })
            .split('\n')
            .filter(
                f =>
                    f &&
                    !f.endsWith('.test.ts') &&
                    !f.includes('/fixtures/') &&
                    !f.includes('/tools/probes/'),
            );
        expect(files).toContain('plugin/live.ts');
        const offenders = files.filter(f =>
            NODE_ONLY.test(code(fs.readFileSync(path.join(ROOT, f), 'utf8'))),
        );
        expect(offenders).toEqual([]);
    });
});
