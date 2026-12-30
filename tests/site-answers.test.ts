// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSupportYaml } from '../packages/sdk/src/game-support/yaml.js';
import { INSTALL_URL, REPO_URL, renderSitePage } from '../tools/site/page.mjs';
import {
    AI_CHECKS,
    AI_STATEMENT,
    APP_WORDS,
    FIRST_STEPS,
    SAFETY,
    SOH_PATH,
} from '../tools/site/sections.mjs';
import { SOH_CURRENT, SOH_GAMES, renderSohPage } from '../tools/site/soh.mjs';
import { WINDOWS_PROGRAMS } from '../packages/daemon/src/attach/windows-programs.js';
import { supportOf } from '../tools/site/support-refresh.mjs';
import {
    LINUX_LATER,
    NOT_SEEN,
    SEEN_HOW,
    WINDOWS_PC_GAMES,
    WINDOWS_SEEN,
    readSupport,
    supportRows,
} from '../tools/site/support.mjs';

/* The front page's answers to a new player's five questions (docs/specs/site.md, SITE-10 to 17). */
const ROOT = path.resolve(import.meta.dirname, '..');
const support = readSupport();
const html = renderSitePage(support);
const doc = new DOMParser().parseFromString(html, 'text/html');
const sohHtml = renderSohPage(support);
const soh = new DOMParser().parseFromString(sohHtml, 'text/html');
const words = (el: Element | null | undefined) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json')) as { version: string };
const lock = JSON.parse(read('plugins.lock.json')) as {
    plugins: { id: string; version: string }[];
};
const SEEN = ['live_played', 'live_route', 'tas_verified', 'shared_save'];

/* the release's tag, where this checkout has it (a shallow CI clone may not) */
const tagExists = (() => {
    try {
        execFileSync('git', ['rev-parse', '-q', '--verify', `refs/tags/v${pkg.version}`], {
            cwd: ROOT,
            stdio: 'ignore',
        });
        return true;
    } catch {
        /* Recovered: no such tag here, so the checks against the tag are skipped. */
        return false;
    }
})();
const atTag = (args: string[]) =>
    execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

describe("the front page's table, 'Does it work for me?'", () => {
    const tableRows = [...doc.querySelectorAll('table.support tbody tr')];

    it('SITE-10: is near the top, before any tab, with the columns Game, Version, Linux, Windows', () => {
        const table = doc.querySelector('table.support');
        expect([...doc.querySelectorAll('table.support thead th')].map(th => words(th))).toEqual([
            'Game',
            'Version',
            'Linux',
            'Windows',
        ]);
        expect(words(doc.querySelector('#works h2'))).toBe('Does it work for me?');
        const tab = doc.querySelector('section[data-tab]');
        const order = table!.compareDocumentPosition(tab!);
        expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('SITE-10: lists exactly the games the data has a build seen working for, each build as the data words it', () => {
        /* worked out here from the file, not through the page's own code */
        const expected = support.plugins
            .flatMap(p => p.games)
            .map(g => ({
                title: g.title,
                builds: g.builds.filter(b => SEEN.includes(b.verification)),
            }))
            .filter(g => g.builds.length > 0)
            .sort((a, b) => a.title.localeCompare(b.title));
        expect(expected.length).toBeGreaterThan(30);
        expect(tableRows.map(r => words(r.querySelector('th')))).toEqual(
            expected.map(g => g.title),
        );
        tableRows.forEach((row, i) => {
            const cells = [...row.querySelectorAll('td')];
            const lines = (td: Element | undefined) =>
                [...(td?.querySelectorAll('.line') ?? [])].map(l => words(l));
            expect(lines(cells[0])).toEqual(expected[i].builds.map(b => b.label));
            expect(lines(cells[1])).toEqual(expected[i].builds.map(b => SEEN_HOW[b.verification]));
        });
        /* a build that was only run in attract mode, or only tested, is not in the page's table */
        const unseen = support.plugins
            .flatMap(p => p.games)
            .flatMap(g => g.builds)
            .filter(b => !SEEN.includes(b.verification));
        expect(unseen.length).toBeGreaterThan(0);
        const shown = tableRows.map(r => words(r)).join(' | ');
        const leaked = unseen
            .filter(
                b =>
                    !support.plugins
                        .flatMap(p => p.games)
                        .some(g =>
                            g.builds.some(
                                x => SEEN.includes(x.verification) && x.label === b.label,
                            ),
                        ),
            )
            .map(b => b.label)
            .filter(label => shown.includes(label));
        expect(leaked).toEqual([]);
        /* and it counts the rest instead of naming them */
        const games = support.plugins.flatMap(p => p.games);
        const left = games.length - expected.length;
        expect(supportRows(support).unseen).toBe(left);
        expect(words(doc.querySelector('#works .notes'))).toContain(`${left} more games`);
        expect(words(doc.querySelector('table.support caption'))).toContain(
            `${expected.length} games seen working`,
        );
    });

    it('SITE-10: names each cell by its column, so a row can stack on a phone', () => {
        for (const row of tableRows) {
            expect([...row.children].map(c => c.getAttribute('data-label'))).toEqual([
                'Game',
                'Version',
                'Linux',
                'Windows',
            ]);
        }
    });

    it('SITE-11: says "Not seen yet" for Windows except for the games it was seen reading, which are in the table', () => {
        const ids = Object.keys(WINDOWS_SEEN);
        expect(ids.length).toBeGreaterThan(0);
        for (const row of tableRows) {
            const id = row.getAttribute('data-game') ?? '';
            const cell = words(row.querySelectorAll('td')[2]);
            expect(cell).toBe(WINDOWS_SEEN[id]?.how ?? NOT_SEEN);
        }
        const shown = tableRows.map(r => r.getAttribute('data-game'));
        expect(ids.filter(id => !shown.includes(id))).toEqual([]);
        /* a console game is a PlayStation one, by the evidence of the memory reader */
        const ps1 = support.plugins.find(p => p.id === 'ps1')?.games.map(g => g.gameId) ?? [];
        const consoleGames = ids.filter(id => !WINDOWS_SEEN[id]?.versions);
        expect(consoleGames.filter(id => !ps1.includes(id))).toEqual([]);
        for (const id of consoleGames)
            expect(WINDOWS_SEEN[id]?.source).toMatch(/windows-memory\.md/);
    });

    it('SITE-11: a PC game seen on Windows names its versions, the releases that read them and its record', () => {
        const pcGames = Object.values(WINDOWS_SEEN).filter(seen => seen.versions);
        expect(pcGames.length).toBeGreaterThan(0);
        for (const { how, source, versions = [] } of pcGames) {
            expect(source).toMatch(/windows-games\.md/);
            expect(how).toMatch(/in releases after \d+\.\d+\.\d+/);
            expect(versions.filter(v => !how.includes(v) || !WINDOWS_PC_GAMES.includes(v))).toEqual(
                [],
            );
        }
    });

    /* the PC games the site says Windows reads and the core's list doesn't, or the reverse; nothing
     * while the list is empty: the words and the first entry land together (WINGAME-22) */
    const notTheSame = (listed: readonly string[]): string[] => {
        const said = Object.keys(WINDOWS_SEEN).filter(id => WINDOWS_SEEN[id]?.versions);
        if (listed.length === 0) return [];
        return [
            ...said.filter(id => !listed.includes(id)),
            ...listed.filter(id => !said.includes(id)),
        ];
    };

    it('SITE-11: the PC games it says Windows reads are those on the core’s list, once the list has one', () => {
        expect(notTheSame(WINDOWS_PROGRAMS.map(p => p.gameId))).toEqual([]);
        expect(notTheSame(SOH_GAMES)).toEqual([]);
        expect(notTheSame(['ship-of-harkinian', 'made-up'])).toEqual([
            '2ship2harkinian',
            'made-up',
        ]);
    });

    it('SITE-11: says which PC it needs, and that Windows reads PlayStation games and, in later releases, two PC ports', () => {
        const works = words(doc.getElementById('works'));
        expect(works).toMatch(/Windows, or with Linux on an x86-64 processor/);
        expect(works).toMatch(/phone or tablet/);
        expect(works).toMatch(/On Windows it reads PlayStation games in RetroArch or DuckStation/);
        expect(works).toMatch(
            /of the console games, only Castlevania: Symphony of the Night has been tried on Windows, by reading its memory/,
        );
        expect(works).toContain(WINDOWS_PC_GAMES);
        const doomReadme = read('docs/specs/windows-memory.md');
        expect(doomReadme).toMatch(/Castlevania: Symphony of the Night on the tester's laptop is/);
    });
});

describe('the support data the table is made of', () => {
    it('SITE-12: is the release the package names, for plugins the core still pins', () => {
        expect(support.release).toBe(`v${pkg.version}`);
        /* a plugin first pinned after that release waits for the next one: a visitor's download
         * doesn't have it */
        const listed = support.plugins.map(p => p.id);
        expect(listed.length).toBeGreaterThan(0);
        expect(lock.plugins.map(p => p.id).filter(id => listed.includes(id))).toEqual(listed);
    });

    it.skipIf(!tagExists)('SITE-12: holds each plugin at the version the release tag pins', () => {
        const pinned = JSON.parse(atTag(['show', `${support.release}:plugins.lock.json`])) as {
            plugins: { id: string; version: string }[];
        };
        expect(support.plugins.map(p => [p.id, p.version])).toEqual(
            pinned.plugins.map(p => [p.id, p.version]),
        );
    });

    it('SITE-12: every row holds known labels, a game once, and a path; a shared save is not worded as played', () => {
        const ids = new Set<string>();
        for (const g of support.plugins.flatMap(p => p.games)) {
            expect(ids.has(g.gameId), `${g.gameId} twice`).toBe(false);
            ids.add(g.gameId);
            expect(g.path).toMatch(/README\.md$/);
            expect(g.builds.length).toBeGreaterThan(0);
            const buildIds = g.builds.map(b => b.id);
            expect(new Set(buildIds).size).toBe(buildIds.length);
            for (const b of g.builds) {
                expect([...SEEN, 'attract_only', 'unit_only']).toContain(b.verification);
                expect(b.label.length).toBeGreaterThan(3);
            }
        }
        const shared = supportRows(support).rows.filter(r =>
            support.plugins
                .flatMap(p => p.games)
                .find(g => g.gameId === r.gameId)
                ?.builds.some(b => b.verification === 'shared_save'),
        );
        expect(shared.length).toBeGreaterThan(0);
        for (const r of shared) {
            const row = doc.querySelector(`tr[data-game="${r.gameId}"]`);
            expect(words(row)).toContain('A saved game shared online was loaded');
        }
        expect(words(doc.querySelector('#works .notes'))).toMatch(/shared save that was loaded/);
    });

    it('SITE-12: reads a game README frontmatter, and nothing else', () => {
        const readme = [
            '---',
            'gameId: demo',
            'title: "Demo: the Game"',
            'builds:',
            '  - id: abc',
            '    label: US disc',
            '    verification: live_route',
            'map:',
            '  status: done',
            '---',
            '',
            '# Demo',
        ].join('\n');
        expect(supportOf(readme, parseSupportYaml, 'x')).toEqual({
            gameId: 'demo',
            title: 'Demo: the Game',
            builds: [{ id: 'abc', label: 'US disc', verification: 'live_route' }],
        });
        expect(supportOf('# A plugin README, no frontmatter\n', parseSupportYaml, 'x')).toBeNull();
        expect(() =>
            supportOf(readme.replace('live_route', 'trust_me'), parseSupportYaml, 'x'),
        ).toThrow(/known verification/);
    });
});

describe('the install and the first session', () => {
    const get = words(doc.getElementById('get'));

    it('SITE-13: gives each system the release’s own path, and says no one-line Linux installer exists', () => {
        expect(get).toMatch(/Windows[\s\S]*Mabel-…-Setup\.exe[\s\S]*Run Mabel now/);
        expect(get).toMatch(/Linux[\s\S]*mabel-….tar\.gz[\s\S]*mabel daemon/);
        expect(get).toMatch(/a one-line installer for Linux is not finished/);
        expect(html).not.toMatch(/curl|install\.sh|\| sh/);
        expect([...doc.querySelectorAll('#get a')].map(a => a.getAttribute('href'))).toContain(
            INSTALL_URL,
        );
    });

    it.skipIf(!tagExists)(
        'SITE-13: the one-line installer is in no release, so it is not claimed',
        () => {
            expect(atTag(['ls-tree', '-r', '--name-only', support.release, 'deploy/linux'])).toBe(
                '',
            );
        },
    );

    it('SITE-14: lists the steps in order, with no minutes promised', () => {
        expect(FIRST_STEPS.map(s => s.id)).toEqual([
            'open',
            'phone',
            'pair',
            'game',
            'build',
            'play',
        ]);
        expect(
            [...doc.querySelectorAll('#first [data-step]')].map(li => li.getAttribute('data-step')),
        ).toEqual(FIRST_STEPS.map(s => s.id));
        expect(words(doc.getElementById('first'))).not.toMatch(/ten minutes|10 minutes/i);
        expect(read('.claude/rules/gaming-pc.md')).toMatch(/about 11 for OoT with the HD pack/);
    });

    const web = (() => {
        const out: string[] = [];
        const walk = (dir: string) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const p = path.join(dir, e.name);
                if (e.isDirectory()) walk(p);
                else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name))
                    out.push(fs.readFileSync(p, 'utf8'));
            }
        };
        walk(path.join(ROOT, 'packages/web/src'));
        return out.join('\n');
    })();

    it('SITE-14: every label it quotes from the app is in the app’s source, and in the release', () => {
        const quoted = [...words(doc.getElementById('first')).matchAll(/“([^”]+)”/g)].map(
            m => m[1],
        );
        expect(quoted.length).toBeGreaterThan(4);
        /* the words of the Windows installer and of Windows itself are checked where they are said */
        const installer =
            read('deploy/windows/Mabel.iss') + read('deploy/windows/README-tester.md');
        const own = new Set(APP_WORDS);
        for (const q of quoted) expect(own.has(q) || /^Run Mabel now$/.test(q)).toBe(true);
        for (const w of APP_WORDS) {
            expect(web, `"${w}" is not in the app's source`).toContain(w);
        }
        expect(installer).toMatch(/Run Mabel now/i);
        expect(installer).toMatch(/Windows protected your PC/);
        expect(installer).toMatch(/"More info"/);
        expect(installer).toMatch(/"Run anyway"/);
        expect(words(doc.getElementById('get'))).toMatch(/“More info”, then “Run anyway”/);
    });
});

/* up to 2.4.2 the app was called GameSlate, so those releases' source says it that way: goes with 2.5.0 */
const inRelease = (label: string): string =>
    support.release === 'v2.4.2' ? label.replaceAll('Mabel', 'GameSlate') : label;

describe('the labels in the release', () => {
    it.skipIf(!tagExists)(
        'SITE-14: every label it quotes from the app is in the release’s own source',
        () => {
            const missing = APP_WORDS.filter(
                w =>
                    atTag([
                        'grep',
                        '-F',
                        '-l',
                        '--',
                        inRelease(w),
                        support.release,
                        '--',
                        'packages/web/src',
                        ':!*.test.*',
                    ]) === '',
            );
            expect(missing).toEqual([]);
        },
    );
});

describe('the safety section', () => {
    it('SITE-15: the page says only what the updater and the release do', () => {
        const page = words(doc.body);
        expect(page).toMatch(
            /which on Linux it checks for updates about every hour \(on Windows, when you open Settings\)/,
        );
        expect(page).toMatch(/a note only when you tap Ask AI on it/);
        expect(page).toMatch(/The Linux download comes with a checksum, not a signature/);
        expect(page).toMatch(/the Windows installer itself is not signed yet/);
        expect(page).toMatch(/tell the other end your PC’s internet address/);
        expect(page).not.toMatch(/Every release is signed/);
        expect(page).not.toMatch(/your progress, your notes and your questions/);
        expect(read('.github/workflows/release.yml')).toMatch(/sha256/);
    });

    const safe = words(doc.getElementById('safe'));

    it('SITE-15: says it only reads the game, as the code does it', () => {
        expect(safe).toMatch(/It only reads the game you play/);
        expect(safe).toMatch(
            /on Windows only RetroArch and DuckStation, and the PC games on Mabel’s own list once you’ve said yes to that game/,
        );
        expect(safe).toMatch(
            /mabel drive, which, to test a plugin, can press keys into a window, send RetroArch a command, pause a program, write to the memory of an emulator it starts itself, and put a save into an emulator’s own profile/,
        );
        expect(safe).toMatch(/project rule, none of Mabel’s plugins is for a game with anti-cheat/);
        expect(safe).toMatch(/not a check in the code/);
        expect(safe).not.toMatch(/never touches a game you are running/);
        expect(safe).not.toMatch(/never reads a game that has anti-cheat/);
        const proc = read('packages/sources/src/os/linux/proc-memory.ts');
        expect(
            [...proc.matchAll(/openSync\(`\/proc\/\$\{pid\}\/mem`, '([^']+)'\)/g)].map(m => m[1]),
        ).toEqual(['r', 'r']);
        const win = read('packages/sources/src/os/windows/windows-memory.ts');
        expect(win).toMatch(/READ_ACCESS = PROCESS_VM_READ \| PROCESS_QUERY_INFORMATION/);
        expect(win).not.toMatch(/WriteProcessMemory|PROCESS_VM_WRITE|PROCESS_VM_OPERATION/);
        expect(read('docs/specs/windows-memory.md')).toMatch(/WINMEM-02[\s\S]*retroarch\.exe/);
    });

    it('SITE-15: says there is no account, and lists each fetch with its timing', () => {
        expect(safe).toMatch(/no sign-up and no login/);
        expect(SAFETY.map(s => s.id)).toEqual(['reads', 'account', 'fetches', 'chat']);
        const fetches = SAFETY.find(s => s.id === 'fetches');
        expect(fetches?.list).toHaveLength(6);
        const list = fetches?.list?.join(' | ') ?? '';
        /* the hourly check is Linux's: the Windows build has no timer (UPDATES-17) */
        expect(list).toMatch(/on Linux about every hour/);
        expect(list).toMatch(/In the Windows build only opening Settings does this, not a timer/);
        expect(list).toMatch(/when you open Settings \(at most once a minute\)/);
        expect(read('packages/daemon/src/install/update-timers.ts')).toMatch(
            /if \(testerBuild\) return \[\]/,
        );
        expect(read('docs/specs/updates.md')).toMatch(
            /never re-read on a timer in the tester's build/,
        );
        /* the pinned downloads: two, one per game (the plugin manifest of the tracked fixture) */
        const manifest = JSON.parse(
            read('tests/fixtures/plugin-manifests/shipofharkinian.json'),
        ) as {
            games: { downloads?: unknown[] }[];
        };
        expect(manifest.games.map(g => g.downloads?.length ?? 0)).toEqual([1, 1]);
        expect(list).toMatch(/only Ship of Harkinian has any: two, the source code of each port/);
        expect(list).toMatch(/Majora’s Mask/);
        expect(list).not.toMatch(/\bMB\b/);
        /* the plugin zips and the developer command's emulator download are on the list */
        expect(list).toMatch(/fetches its description and its zip/);
        expect(list).toMatch(/mabel drive[^|]*when you ask it to run a game in BizHawk/);
        expect(list).toMatch(/drive tas or drive attract with --emulator bizhawk/);
        expect(read('packages/drive/src/common/bizhawk-install.ts')).toMatch(
            /io\.download\(url, zip\)/,
        );
        expect(safe).toMatch(/every fetch we know of/);
        expect(safe).toMatch(/once a day/);
        expect(safe).toMatch(/internet address/);
        expect(read('packages/daemon/src/install/update-timers.ts')).toMatch(
            /UPDATE_CHECK_MS = 60 \* 60 \* 1000/,
        );
        expect(read('packages/daemon/src/updates/updater.ts')).toMatch(
            /CHECK_EVERY_MS = 24 \* 60 \* 60 \* 1000/,
        );
        expect(read('deploy/windows/README-tester.md')).toMatch(/Each check tells GitHub/);
        expect(read('docs/specs/reports.md')).toMatch(
            /only when the\s+tester taps \*\*Open on GitHub/,
        );
    });
});

describe('the Ship of Harkinian page', () => {
    it('SITE-16: is linked from the table, and holds SITE-04’s rules', () => {
        expect([...doc.querySelectorAll('a')].map(a => a.getAttribute('href'))).toContain(SOH_PATH);
        const head = soh.head.firstElementChild;
        expect(head?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
        expect(head?.getAttribute('content')).toContain("script-src 'none'");
        expect(soh.querySelectorAll('script')).toHaveLength(0);
        expect(sohHtml).not.toMatch(/mac ?os|os x|apple silicon|\son[a-z]+=/i);
        for (const el of soh.querySelectorAll('[src], link[href]')) {
            expect(el.getAttribute('src') ?? el.getAttribute('href')).not.toMatch(
                /^(https?:)?\/\//,
            );
        }
        for (const a of soh.querySelectorAll('a[href^="http"]')) {
            expect(a.getAttribute('href')?.startsWith(REPO_URL)).toBe(true);
            expect(a.getAttribute('rel')).toContain('noreferrer');
        }
        expect(soh.querySelector('link[rel=stylesheet][href="../site.css"]')).not.toBeNull();
    });

    it('SITE-16: names as read only versions the data lists, and says the current one is not read', () => {
        const plugin = support.plugins.find(p => p.id === 'shipofharkinian');
        const listed = (plugin?.games ?? []).flatMap(g => g.builds.map(b => b.label)).join(' ');
        expect(listed).toContain('9.1.2');
        expect(listed).not.toContain(SOH_CURRENT);
        const version = words(soh.getElementById('version'));
        for (const game of soh.querySelectorAll('[data-game] li')) {
            expect(listed).toContain(words(game).split(':')[0]);
        }
        expect(version).toMatch(
            new RegExp(`Not supported in that release:[^.]*${SOH_CURRENT.replace(/\./g, '\\.')}`),
        );
        expect(version).toContain(WINDOWS_PC_GAMES);
        const onWindows = SOH_GAMES.flatMap(id => WINDOWS_SEEN[id]?.versions ?? []);
        const onLinuxLater = Object.values(LINUX_LATER).flat();
        const later = version
            .split('. ')
            .find(s => /^Releases after it also read .* on Linux$/.test(s));
        expect(onLinuxLater.filter(v => !later?.includes(v))).toEqual([]);
        const seenVersions = new Set(words(soh.body).match(/\b\d+\.\d+\.\d+\b/g));
        for (const v of seenVersions) {
            expect(
                [SOH_CURRENT, support.release.slice(1), ...onWindows, ...onLinuxLater].includes(
                    v,
                ) || listed.includes(v),
            ).toBe(true);
        }
    });

    it('SITE-16: the front page names the release that reads only the old version, and never says 9.3.3 is unsupported', () => {
        const works = words(doc.getElementById('works'));
        expect(works).toContain('Mabel 2.4.2 reads version 9.1.2 only, on Linux');
        expect(works).toContain('Releases after it also read 9.3.3, on Linux and on Windows');
        expect(works).not.toMatch(/9\.3\.3[^.]*not supported/);
    });

    it('SITE-16: says what it shows, what it does not track, and how to report', () => {
        expect(soh.querySelectorAll('[data-shows]')).toHaveLength(4);
        expect(words(soh.getElementById('not-tracked'))).toMatch(/Not tracked/);
        expect(words(soh.getElementById('not-tracked'))).toMatch(/Not yet confirmed/);
        const report = words(soh.getElementById('report'));
        for (const w of ['Report a problem', 'Open on GitHub (sends this text to GitHub)']) {
            expect(report).toContain(w);
            expect(APP_WORDS).toContain(w);
        }
        expect(
            soh.querySelector('#report a[href$="mabelguide-shipofharkinian/issues"]'),
        ).not.toBeNull();
    });
});

describe('the AI statement', () => {
    it('SITE-17: says what Claude did, what the maintainer does, and what to check', () => {
        const ai = words(doc.getElementById('ai'));
        expect(words(doc.querySelector('#ai h2'))).toBe('How AI is used here');
        expect(ai).toMatch(/written with Claude Code, Anthropic's coding assistant/);
        expect(ai).toMatch(/Ryan Powell, directs the work, owns the project/);
        expect(ai).toMatch(/approves each release on GitHub/);
        expect(ai).toMatch(/Co-Authored-By: Claude/);
        expect(ai).toMatch(/not mean the code is free of mistakes/);
        expect(ai).toMatch(/hint chat is an AI too, and can be wrong/);
        expect(AI_STATEMENT).toHaveLength(3);
        expect(AI_CHECKS).toHaveLength(5);
        expect([...doc.querySelectorAll('#ai a')].map(a => a.getAttribute('href'))).toEqual(
            expect.arrayContaining([`${REPO_URL}/issues`, `${REPO_URL}/commits/main`]),
        );
    });

    /* README markdown as plain words: links are their labels, line breaks are spaces */
    const plain = (md: string) =>
        md
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    const unitsOf = () => [...AI_STATEMENT, ...AI_CHECKS].map(plain);
    /* the units of the site's statement the README's section lacks; throws when it has no section */
    const missingFrom = (readme: string) => {
        const at = readme.indexOf('## How AI is used here');
        if (at < 0) throw new Error('the README has no "How AI is used here" section');
        const rest = readme.slice(at + 3);
        const end = rest.indexOf('\n## ');
        const section = plain(end < 0 ? rest : rest.slice(0, end));
        return unitsOf().filter(u => !section.includes(u));
    };
    it('SITE-17: the comparison fails on one changed unit, on a missing section, and compares every unit', () => {
        const units = unitsOf();
        expect(units).toHaveLength(8);
        const readme = `# R\n\n## How AI is used here\n\n${units.join('\n\n')}\n\n## Credits\n`;
        expect(missingFrom(readme)).toEqual([]);
        for (const u of units) expect(missingFrom(readme.replace(u, 'x'))).toEqual([u]);
        expect(() => missingFrom('# R\n\n## Credits\n')).toThrow(/no "How AI is used here"/);
    });

    it('SITE-17: every paragraph and bullet is the README’s', () => {
        /* throws when the README has no section; otherwise lists each unit it lacks */
        expect(missingFrom(read('README.md'))).toEqual([]);
    });
});
