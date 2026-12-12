import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * A pack README that says no decompilation covers its game records the search behind that, with
 * its date (.claude/rules/memory-offsets.md): "Decomp search (2026-12-08): ...". Why: on
 * 2026-12-07 Bomberman Hero's and Mario Tennis's READMEs said no decomp existed while one did for
 * each, and their addresses were found from TAS replays instead.
 *
 * The same file is the core's `tests/decomp-search.test.ts` and the plugin template's
 * `plugin/decomp-search.test.ts`; the template test fails when they differ. The core has no pack
 * READMEs, so there only the table below runs.
 */
const SAYS_NONE = /\bno decomp/i;
const SEARCH = /decomp search \(\d{4}-\d{2}-\d{2}\)/i;

/** The READMEs that say no decomp exists without a dated search. */
export function unsearchedClaims(readmes: ReadonlyArray<{ path: string; text: string }>): string[] {
    return readmes.filter(r => SAYS_NONE.test(r.text) && !SEARCH.test(r.text)).map(r => r.path);
}

function packReadmes(): Array<{ path: string; text: string }> {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: import.meta.dirname,
        encoding: 'utf8',
    }).trim();
    const plugin = path.join(root, 'plugin');
    if (!fs.existsSync(plugin)) return [];
    /* plugin/<game>/README.md, and plugin/README.md in a plugin of one game */
    const folders = fs
        .readdirSync(plugin, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => path.join(plugin, d.name, 'README.md'));
    return [path.join(plugin, 'README.md'), ...folders]
        .filter(p => fs.existsSync(p))
        .map(p => ({ path: path.relative(root, p), text: fs.readFileSync(p, 'utf8') }));
}

describe('decomp searches', () => {
    it.each([
        ['says none, no search', '**No decompilation** covers this game.', ['a']],
        [
            'says none, with a dated search',
            'No decomp found. Decomp search (2026-12-08): none.',
            [],
        ],
        ['says none, an undated search', 'No decompilation. Decomp search: GitHub.', ['a']],
        ['names its decomp', 'Offsets from the decomp (zeldaret/oot).', []],
    ])('%s', (_, text, flagged) => {
        expect(unsearchedClaims([{ path: 'a', text }])).toEqual(flagged);
    });

    it('every pack README saying no decomp records a dated search', () => {
        expect(unsearchedClaims(packReadmes())).toEqual([]);
    });
});
