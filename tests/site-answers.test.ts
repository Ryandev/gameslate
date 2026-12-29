// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURE_IDS } from '../packages/sdk/src/game-support/support-features.js';
import { sampleFile } from '../packages/sdk/src/game-support/testing/sample-file.js';
import { SAMPLE_YAML } from '../packages/sdk/src/game-support/testing/sample-game.js';
import {
    AI_CHECKS,
    AI_STATEMENT,
    APP_WORDS,
    FIRST_STEPS,
    SAFETY,
    renderDetailsPage,
} from '../tools/site/sections.mjs';
import { LINUX_BY_HAND_URL, REPO_URL, SITE_CSP } from '../tools/site/shell.mjs';
import { READ_AGAINST, renderSohPage } from '../tools/site/soh.mjs';
import {
    collectPlugins,
    recordFiles,
    supportOf,
    supportOfJson,
} from '../tools/site/support-refresh.mjs';
import { readSupport } from '../tools/site/support.mjs';

/* The site's details page, its Ship of Harkinian page and the support data (docs/specs/site.md). */
const ROOT = path.resolve(import.meta.dirname, '..');
const support = readSupport();
const html = renderDetailsPage(support, { readsEmulators: true });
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

/* the release's tag, where the data is a release's and this checkout has it (a shallow CI clone may
 * not) */
const tagExists = (() => {
    if (support.release === 'main') return false;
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

describe('the support data the games are made of', () => {
    it('SITE-12: is the release the package names, or main between releases, for plugins the core still pins', () => {
        expect(['main', `v${pkg.version}`]).toContain(support.release);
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

    it('SITE-12: every row holds known labels, a game once, and and a path', () => {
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
    });

    it('SITE-12: reads a game README frontmatter, and nothing else', () => {
        const readme = `---\n${SAMPLE_YAML}\n---\n\n# Demo\n`;
        const game = supportOf(readme);
        expect(game?.source).toBe('readme');
        expect(game?.builds.length).toBeGreaterThan(0);
        for (const b of game?.builds ?? [])
            expect(Object.keys(b)).toEqual(['id', 'label', 'verification']);
        /* what a README's table can't say is in none of the four lists, never a "no" */
        const { yes = [], no = [], na = [], partial = {} } = game?.features ?? {};
        const said = [...yes, ...no, ...na, ...Object.keys(partial)];
        expect(said).toContain('map.playerPosition');
        expect(said).not.toContain('map.enemyHealthBars');
        expect(supportOf('# A plugin README, no frontmatter\n')).toBeNull();
        expect(() =>
            supportOf(readme.replace(/verification: \w+/, 'verification: trust_me')),
        ).toThrow(/verification/);
    });

    it('SITE-12: a game whose record is a support.json is read from it, not from its README', () => {
        expect(
            recordFiles([
                'README.md',
                'plugin/a/README.md',
                'plugin/a/support.json',
                'plugin/b/README.md',
                'docs/specs/README.md',
                'verify/support.json',
            ]),
        ).toEqual([
            { file: 'plugin/a/support.json', readme: 'plugin/a/README.md' },
            { file: 'plugin/b/README.md', readme: 'plugin/b/README.md' },
        ]);
        const game = supportOfJson(JSON.stringify(sampleFile()));
        expect(game).toMatchObject({ gameId: sampleFile().gameId, source: 'record' });
        const said = [
            ...game.features.yes,
            ...game.features.no,
            ...game.features.na,
            ...Object.keys(game.features.partial),
        ];
        expect(said.sort()).toEqual([...FEATURE_IDS].sort());
        expect(() => supportOfJson('{"gameId":"demo"}')).toThrow();
    });

    it('SITE-19: a pinned plugin that yields no game stops the refresh, naming it', () => {
        const record = JSON.stringify(sampleFile());
        const pin = (id: string) => ({ id, repo: `someone/${id}`, version: '1.2.3' });
        /* `moved` keeps its record where the refresh does not look; `bare` has a README with none */
        const trees: Record<string, string> = {
            good: 'README.md\nplugin/demo/support.json',
            moved: 'README.md\nrecords/demo.json',
            bare: 'README.md\nplugin/demo/README.md',
        };
        const gh = (args: string[]) => {
            const [, id, what] = /^repos\/someone\/(\w+)\/(git|contents)\//.exec(args[1]) ?? [];
            if (what === 'git') return trees[id];
            return args[1].includes('support.json') ? record : '# Demo, no record\n';
        };
        expect(collectPlugins([pin('good')], gh)).toMatchObject([
            { id: 'good', version: '1.2.3', games: [{ gameId: sampleFile().gameId }] },
        ]);
        for (const id of ['moved', 'bare']) {
            expect(() => collectPlugins([pin('good'), pin(id)], gh)).toThrow(
                `someone/${id}@v1.2.3: no game's support record found`,
            );
        }
        /* and the file the page is built from holds none */
        expect(support.plugins.filter(p => p.games.length === 0).map(p => p.id)).toEqual([]);
    });
});

describe('the install and the first session', () => {
    const get = words(doc.getElementById('get'));

    it('SITE-13: gives each system the release’s own path, with the one-line Linux install', () => {
        expect(get).toMatch(/Windows[\s\S]*GameSlate-…-Setup\.exe[\s\S]*Run GameSlate now/);
        expect(get).toContain(
            `curl -fsSL https://raw.githubusercontent.com/Ryandev/gameslate/${support.release}/deploy/linux/install.sh | sh`,
        );
        expect([...doc.querySelectorAll('#get a')].map(a => a.getAttribute('href'))).toContain(
            LINUX_BY_HAND_URL,
        );
    });

    it.skipIf(!tagExists)('SITE-13: the release the line names holds the installer', () => {
        expect(atTag(['ls-tree', '-r', '--name-only', support.release, 'deploy/linux'])).toContain(
            'deploy/linux/install.sh',
        );
    });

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

    it('SITE-21: says GameSlate asks to build the maps, and builds them while you play', () => {
        const step = FIRST_STEPS.find(s => s.id === 'build')?.text ?? '';
        expect(step).not.toMatch(/until you build/);
        expect(step).toMatch(/it asks, and lists the files[^.]*“Build maps”/);
        expect(step).toMatch(/while you play, starting with the place you are in/);
        /* the criteria it rests on, still promised by the app */
        const map = read('docs/specs/map.md');
        expect(map).toMatch(
            /\*\*MAP-51\*\* A build starts with the part for the place the player is in/,
        );
        expect(map).toMatch(
            /\*\*MAP-86\*\* A build the PC starts by itself, or one the player starts/,
        );
        expect(read('docs/specs/first-run.md')).toMatch(
            /\*\*FIRSTRUN-10\*\* When a game is being read[^:]*GameSlate asks: "Build the maps for/,
        );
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
            read('deploy/windows/GameSlate.iss') + read('deploy/windows/README-tester.md');
        const own = new Set(APP_WORDS);
        for (const q of quoted) expect(own.has(q) || /^Run GameSlate now$/.test(q)).toBe(true);
        for (const w of APP_WORDS) {
            expect(web, `"${w}" is not in the app's source`).toContain(w);
        }
        expect(installer).toMatch(/Run GameSlate now/i);
        expect(installer).toMatch(/Windows protected your PC/);
        expect(installer).toMatch(/"More info"/);
        expect(installer).toMatch(/"Run anyway"/);
        expect(words(doc.getElementById('get'))).toMatch(/“More info”, then “Run anyway”/);
    });
});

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
                        w,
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
        expect(page).toMatch(/a note only when you tap Ask AI on that note/);
        expect(page).toMatch(/The Linux download comes with a checksum, not a signature/);
        expect(page).toMatch(/the Windows installer itself is not signed yet/);
        expect(page).toMatch(/tells the other end your PC’s internet address/);
        expect(page).not.toMatch(/Every release is signed/);
        expect(page).not.toMatch(/your progress, your notes and your questions/);
        expect(read('.github/workflows/release.yml')).toMatch(/sha256/);
    });

    const safe = words(doc.getElementById('safe'));

    it('SITE-15: says it only reads the game, as the code does it', () => {
        expect(safe).toMatch(/It only reads the game you play/);
        expect(safe).toMatch(
            /on Windows only RetroArch and DuckStation, and the PC games on GameSlate’s own list once you’ve said yes to that game/,
        );
        expect(safe).toMatch(
            /gameslate drive, which, to test a plugin, can press keys into a window, send RetroArch a command, pause a program, write to the memory of an emulator it starts itself, and put a save into an emulator’s own profile/,
        );
        expect(safe).toMatch(
            /project rule, none of GameSlate’s plugins is for a game with anti-cheat/,
        );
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
        expect(SAFETY.map(s => s.id)).toEqual(['reads', 'account', 'fetches', 'chat', 'updates']);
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
        expect(list).toMatch(/gameslate drive[^|]*when you ask it to run a game in BizHawk/);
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
    it('SITE-16: is its own page under SITE-04’s rules', () => {
        const head = soh.head.firstElementChild;
        expect(head?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
        expect(head?.getAttribute('content')).toBe(SITE_CSP);
        expect(soh.querySelectorAll('script')).toHaveLength(0);
        expect(sohHtml).not.toMatch(/mac ?os|os x|apple silicon|\son[a-z]+=/i);
        for (const el of soh.querySelectorAll('[src], link[href]')) {
            expect(el.getAttribute('src') ?? el.getAttribute('href')).not.toMatch(
                /^(https?:)?\/\//,
            );
        }
        for (const a of soh.querySelectorAll('a[href^="http"]')) {
            expect(a.getAttribute('rel')).toContain('noreferrer');
        }
        expect(soh.querySelector('link[rel=stylesheet][href="../site.css"]')).not.toBeNull();
    });

    it('SITE-16: names as read only versions the data lists, and says others are not read', () => {
        const plugin = support.plugins.find(p => p.id === 'shipofharkinian');
        const listed = (plugin?.games ?? []).flatMap(g => g.builds.map(b => b.label)).join(' ');
        expect(listed).toContain('9.1.2');
        const version = words(soh.getElementById('version'));
        for (const game of soh.querySelectorAll('[data-game] li')) {
            expect(listed).toContain(words(game).split(':')[0]);
        }
        expect(version).toMatch(
            /Not supported yet: any version of the two ports[^.]*not named above/,
        );
        const seenVersions = new Set(words(soh.body).match(/\b\d+\.\d+\.\d+\b/g));
        for (const v of seenVersions) {
            expect(v === support.release.slice(1) || listed.includes(v)).toBe(true);
        }
    });

    it('SITE-20: was read against the plugin the release carries, or a later one', () => {
        const pinned = support.plugins.find(p => p.id === 'shipofharkinian')?.version ?? '';
        expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
        expect(
            READ_AGAINST.localeCompare(pinned, 'en', { numeric: true }),
            `the release carries the plugin at ${pinned}, and the page's lists were read against ${READ_AGAINST}: see READ_AGAINST in tools/site/soh.mjs`,
        ).toBeGreaterThanOrEqual(0);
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
            soh.querySelector('#report a[href$="gameslate-shipofharkinian/issues"]'),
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
