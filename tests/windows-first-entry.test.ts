import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    WINDOWS_PROGRAMS,
    WindowsProgramSchema,
    type WindowsProgram,
} from '../packages/daemon/src/attach/windows-programs.js';
import { readSupport } from '../tools/site/support.mjs';
import { renderSitePage } from '../tools/site/page.mjs';

/* The first Windows game on the core's list (docs/specs/windows-games.md, WINGAME-22, 23): the
 * pages that tell a player what Windows reads must change in the same change. */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const PAGES = {
    'the site front page': () => renderSitePage(readSupport()),
    'the README': () => read('README.md'),
    "the Windows tester's README": () => read('deploy/windows/README-tester.md'),
};

/** The pages that still say PC ports are read on Linux only, when the list has an entry. */
export function stalePages(
    list: readonly WindowsProgram[],
    pages: Record<string, () => string> = PAGES,
): string[] {
    if (list.length === 0) return [];
    return Object.entries(pages)
        .filter(([, text]) => /read on Linux only/i.test(text().replace(/\s+/g, ' ')))
        .map(([name]) => name);
}

/* a made-up entry, never the shipped list */
const madeUp = WindowsProgramSchema.parse({
    pluginId: 'made-up',
    gameId: 'made-up',
    exeName: 'made-up.exe',
    buildId: 'a'.repeat(32),
    sha256: 'b'.repeat(64),
    liveCodeSha256: 'c'.repeat(64),
    antiCheat: 'none',
    checked: { source: 'made up', date: '2026-12-26' },
});

describe('WINGAME-22: the first list entry comes with the words that say Windows reads PC games', () => {
    it('WINGAME-22: with a made-up entry, a page that says "read on Linux only" is found', () => {
        expect(stalePages([madeUp], { page: () => 'the ports are read on Linux only.' })).toEqual([
            'page',
        ]);
        expect(stalePages([madeUp], { page: () => 'Windows reads this game too.' })).toEqual([]);
    });

    it('WINGAME-22: with an empty list nothing is stale, however the pages read', () => {
        expect(stalePages([], { page: () => 'read on   Linux only' })).toEqual([]);
    });

    it('WINGAME-22: the shipped list, as it is now, leaves none of the real pages saying it', () => {
        expect(stalePages(WINDOWS_PROGRAMS)).toEqual([]);
    });

    it('WINGAME-22: the real pages still say it today, so the check above has teeth when an entry arrives', () => {
        const saying = stalePages([madeUp]);
        expect(saying).toContain('the README');
        expect(saying).toContain("the Windows tester's README");
    });
});

describe('WINGAME-23: the steps for adding an entry', () => {
    const spec = read('docs/specs/windows-games.md');
    const steps = spec.slice(
        spec.indexOf('- **WINGAME-23**'),
        spec.indexOf('## Exactly this build'),
    );

    it('WINGAME-23: record whether the program loads Steam’s client library, after the developer-build run and before anti-cheat', () => {
        const at = (needle: string) => steps.indexOf(needle);
        expect(at('named `*.exe`')).toBeGreaterThan(0);
        expect(at('developer build')).toBeGreaterThan(at('named `*.exe`'));
        expect(at("Steam's client library")).toBeGreaterThan(at('developer build'));
        expect(at('steamclient64.dll')).toBeGreaterThan(0);
        expect(at('anti-cheat')).toBeGreaterThan(at("Steam's client library"));
        expect(at('read on Linux')).toBeGreaterThan(at('anti-cheat'));
    });
});
