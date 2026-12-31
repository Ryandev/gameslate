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
import { WINDOWS_URL } from '../tools/site/shell.mjs';
import { renderFaqPage } from '../tools/site/faq.mjs';

/* The first Windows game on the core's list (docs/specs/windows-games.md, WINGAME-22, 23): the
 * pages that tell a player what Windows reads must change in the same change. */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const PAGES = {
    'the site front page': () => renderSitePage(readSupport(), { readsEmulators: true }),
    "the site's questions": () => renderFaqPage(readSupport(), { readsEmulators: true }),
    'the README': () => read('README.md'),
    "the README's page on Windows": () => read('docs/install-windows.md'),
    "the Windows tester's README": () => read('deploy/windows/README-tester.md'),
};

/* the site says what Windows reads in a few lines, and the README in none: both link the page */
const FULL = Object.entries(PAGES).filter(
    ([name]) => !name.startsWith('the site') && name !== 'the README',
);

/* One sentence at a time. Stale once a game is listed: a sentence that says PC ports are read on
 * Linux only without being about "the other PC ports" (a game on the list is read on Windows too),
 * and the site's "no other kind of game yet". */
const sentences = (text: string) => text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s/);
const staleSentence = (s: string) =>
    (/read on Linux only/i.test(s) && !/the other PC ports are read on Linux only/i.test(s)) ||
    /no other kind of game yet/i.test(s);

/** The pages that still say Windows reads no PC game, when the list has an entry. */
export function stalePages(
    list: readonly WindowsProgram[],
    pages: Record<string, () => string> = PAGES,
): string[] {
    if (list.length === 0) return [];
    return Object.entries(pages)
        .filter(([, text]) => sentences(text()).some(staleSentence))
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
    loadsSteamClient: false,
    checked: { source: 'made up', date: '2026-12-26' },
});

describe('WINGAME-22: the first list entry comes with the words that say Windows reads PC games', () => {
    /* fixed sample text, so the check keeps its teeth whatever the real pages say */
    it.each([
        'the ports are read on Linux only.',
        'Ship of Harkinian (and Majora’s Mask) and the other PC ports don’t work on Windows yet: they are read on   Linux only.',
        'On Windows it reads PlayStation games, and no other kind of game yet: the PC ports are read on Linux only.',
        'It reads PlayStation games in RetroArch, and no other kind of game yet.',
    ])('WINGAME-22: with a made-up entry, the sentence "%s" is found', text => {
        expect(stalePages([madeUp], { page: () => `Hello. ${text} Bye.` })).toEqual(['page']);
    });

    it.each([
        'Windows reads this game too.',
        'Ship of Harkinian is read on Windows; the other PC ports are read on Linux only.',
    ])('WINGAME-22: with a made-up entry, the true sentence "%s" is let through', text => {
        expect(stalePages([madeUp], { page: () => text })).toEqual([]);
    });

    it('WINGAME-22: with an empty list nothing is stale, however the pages read', () => {
        expect(stalePages([], { page: () => 'read on   Linux only' })).toEqual([]);
    });

    it('WINGAME-22: the shipped list, as it is now, leaves none of the real pages saying it', () => {
        expect(stalePages(WINDOWS_PROGRAMS)).toEqual([]);
    });

    it('WINGAME-22: the real pages are ready for an entry, and still say which ports Linux alone reads', () => {
        expect(stalePages([madeUp])).toEqual([]);
        for (const [, page] of FULL)
            expect(page().replace(/\s+/g, ' ')).toMatch(
                /the other PC ports are read on Linux only/,
            );
    });
});

describe('WINGAME-22: what the pages say of the PC games on Windows is true', () => {
    it.each(FULL)(
        'WINGAME-22: %s says enemies have health bars there, and that mods are not checked',
        (_, page) => {
            const text = page().replace(/\s+/g, ' ');
            expect(text).not.toMatch(/no health bars/);
            expect(text).toMatch(/health bars there/);
            expect(text).toMatch(/a modded game may show wrong things/);
        },
    );
});

describe('WINGAME-22: the site’s short answer', () => {
    const page = PAGES["the site's questions"]().replace(/\s+/g, ' ');

    it('WINGAME-22: names each listed PC game with its versions, says the rest need Linux, and links the page on Windows', () => {
        expect(page).toMatch(/2 Ship 2 Harkinian 4\.0\.2 and 5\.0\.1, the official download/);
        expect(page).toMatch(/Ship of Harkinian 9\.3\.3, the official download/);
        expect(page).toMatch(/The other PC games and consoles need Linux for now/);
        expect(page).toMatch(/A modded game may show wrong things/);
        expect(page).toContain(`href="${WINDOWS_URL}"`);
        expect(WINDOWS_URL).toMatch(/docs\/install-windows\.md$/);
    });
});

describe('WINGAME-23: the steps for adding an entry', () => {
    const spec = read('docs/specs/windows-games.md');
    const steps = spec.slice(
        spec.indexOf('- **WINGAME-23**'),
        spec.indexOf('## Exactly this build'),
    );

    it('WINGAME-23: the anti-cheat finding comes before the program is run by the developer build, and the Steam library after it', () => {
        const at = (needle: string) => steps.indexOf(needle);
        expect(at('named `*.exe`')).toBeGreaterThan(0);
        expect(at('anti-cheat')).toBeGreaterThan(at('named `*.exe`'));
        expect(at('developer build')).toBeGreaterThan(at('anti-cheat'));
        expect(at("Steam's client library")).toBeGreaterThan(at('developer build'));
        expect(at('steamclient64.dll')).toBeGreaterThan(0);
        const field = steps.indexOf('`loadsSteamClient`: if it does');
        expect(field).toBeGreaterThan(at("Steam's client library"));
        expect(at('read on Linux')).toBeGreaterThan(field);
    });

    it('WINGAME-23: the records are saved as the steps go, and checked.source claims only what they back', () => {
        const text = steps.replace(/\s+/g, ' ');
        expect(text).toContain("the exe's import table");
        expect(text).toContain("Save the program's module list (names only) once a save is loaded");
        expect(text).toContain('It claims only what a saved record backs');
    });
});
