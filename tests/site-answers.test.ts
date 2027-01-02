// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RETRY_WAITS_MS } from '../packages/daemon/src/install/first-start.js';
import { FEATURE_IDS } from '../packages/sdk/src/game-support/support-features.js';
import { sampleFile } from '../packages/sdk/src/game-support/testing/sample-file.js';
import { SAMPLE_YAML } from '../packages/sdk/src/game-support/testing/sample-game.js';
import { APP_WORDS, INSTALLER_WORDS, faqGroups, renderFaqPage } from '../tools/site/faq.mjs';
import { LINUX_BY_HAND_URL, SAFETY_URL, SITE_CSP } from '../tools/site/shell.mjs';
import { READ_AGAINST, renderSohPage } from '../tools/site/soh.mjs';
import {
    collectPlugins,
    recordFiles,
    supportOf,
    supportOfJson,
} from '../tools/site/support-refresh.mjs';
import { readSupport } from '../tools/site/support.mjs';

/* The site's questions and the documents their answers link, its Ship of Harkinian page and the support data (docs/specs/site.md). */
const ROOT = path.resolve(import.meta.dirname, '..');
const support = readSupport();
const APP = { readsEmulators: true };
const html = renderFaqPage(support, APP);
const doc = new DOMParser().parseFromString(html, 'text/html');
const sohHtml = renderSohPage(support);
const soh = new DOMParser().parseFromString(sohHtml, 'text/html');
const words = (el: Element | null | undefined) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const answer = (id: string) => words(doc.getElementById(id));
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

    it('SITE-64: keeps the note of a "no" beside the list of them, and only a note that is there', () => {
        const file = sampleFile();
        const record = {
            ...file,
            features: {
                ...file.features,
                'map.rotate': { state: 'no', note: 'Waits for the 3D view' },
                'map.tilt3d': { state: 'no' },
            },
        };
        const game = supportOfJson(JSON.stringify(record));
        expect(game.features.no).toEqual(expect.arrayContaining(['map.rotate', 'map.tilt3d']));
        expect(game.features.noNotes).toEqual({ 'map.rotate': 'Waits for the 3D view' });
        /* a record with no such note writes no such field, so the file is as it was */
        const plain = supportOfJson(JSON.stringify(file));
        expect('noNotes' in plain.features).toBe(false);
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

describe('the questions', () => {
    const questions = faqGroups(support, APP).flatMap(g => g.questions);

    it('SITE-32: is titled FAQ, with a line under it and its questions in groups', () => {
        expect(words(doc.querySelector('h1'))).toBe('FAQ');
        expect(words(doc.querySelector('.lead')).split(' ').length).toBeLessThan(15);
        expect([...doc.querySelectorAll('.faq > h2')].map(h => words(h))).toEqual([
            'Getting started',
            'Games',
            'Safety',
            'About',
        ]);
        expect(questions.length).toBeGreaterThanOrEqual(12);
        expect(questions.length).toBeLessThanOrEqual(16);
        for (const { q } of questions) expect(q).toMatch(/^[A-Z].*\?$/);
    });

    it('SITE-32: every question is a native accordion, closed, and none closes another', () => {
        const all = [...doc.querySelectorAll('.faq details')];
        expect(all.map(d => words(d.querySelector('summary')))).toEqual(questions.map(q => q.q));
        for (const d of all) {
            expect(d.hasAttribute('open'), words(d.querySelector('summary'))).toBe(false);
            /* a shared name is what makes a browser close the others */
            expect(d.hasAttribute('name')).toBe(false);
            expect(d.firstElementChild?.tagName).toBe('SUMMARY');
        }
        expect(doc.querySelectorAll('.faq [hidden]')).toHaveLength(0);
    });

    it('SITE-34: every answer has an id of its own, inside its question', () => {
        const ids = [...doc.querySelectorAll('[id]')].map(e => e.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const { id, q } of questions)
            expect(words(doc.getElementById(id)?.closest('details')?.querySelector('h3'))).toBe(q);
    });

    it.each(questions.map(q => [q.q, q] as const))(
        'SITE-35: "%s" starts with the plain answer, and is short',
        (_, { id, steps }) => {
            const el = doc.getElementById(id);
            expect(el?.firstElementChild?.tagName).toBe('P');
            const first = words(el?.firstElementChild);
            expect(first.split(' ').length, first).toBeLessThanOrEqual(30);
            expect(first.match(/[.!?](?= |$)/g)?.length ?? 0, first).toBeLessThanOrEqual(2);
            const all = answer(id);
            expect(all.split(' ').length, all).toBeLessThanOrEqual(steps ? 90 : 75);
        },
    );

    it('SITE-35: no answer holds a hash, a count of commits, a developer command or a source path', () => {
        for (const { id } of questions) {
            const all = answer(id);
            expect(all).not.toMatch(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,}\b/);
            expect(all).not.toMatch(/\bcommits?\b/i);
            expect(all).not.toMatch(/mabel drive|\byarn\b|\bbizhawk\b/i);
            /* the install line is the one address with a path in it */
            const prose = all.replace(/https:\/\/raw\.\S+/, '');
            expect(prose).not.toMatch(/\b(docs|packages|tools|tests)\/|\.(md|ts|mjs)\b/);
        }
    });
});

/* a document in the repository as plain words: links are their labels, marks and breaks are gone */
const plain = (md: string) =>
    md
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*/g, '')
        .replace(/\s+/g, ' ')
        .trim();
/* one `## ` section of a document, as plain words */
const sectionOf = (file: string, heading: string) => {
    const text = read(file);
    const at = text.indexOf(`\n## ${heading}\n`);
    if (at < 0) throw new Error(`${file} has no "${heading}" section`);
    const rest = text.slice(at + 4);
    const end = rest.indexOf('\n## ');
    return plain(end < 0 ? rest : rest.slice(0, end));
};
/* where GitHub puts a heading's link */
const anchorOf = (heading: string) =>
    heading
        .toLowerCase()
        .replace(/[^a-z0-9 -]/g, '')
        .replace(/ /g, '-');

describe('the exact facts an answer leaves out', () => {
    it('SITE-35: each link from an answer to a document in the repository names a file and a heading in it', () => {
        const links = [...doc.querySelectorAll('.faq a')]
            .map(a => a.getAttribute('href') ?? '')
            .filter(h =>
                /^https:\/\/github\.com\/mabelguide\/mabelguide(\/blob\/main\/|#)/.test(h),
            );
        expect(links).toEqual(expect.arrayContaining(Object.values(SAFETY_URL)));
        for (const href of links) {
            const url = new URL(href);
            const file = url.pathname.split('/blob/main/')[1] ?? 'README.md';
            const headings = [...read(file).matchAll(/^#+ (.+)$/gm)].map(m => anchorOf(m[1]));
            /* a link with no # is to the whole file */
            expect(['', ...headings], href).toContain(url.hash.slice(1));
        }
    });
});

describe('the install and the first session', () => {
    const get = answer('install');

    it('SITE-13: gives each system the release’s own path, with the one-line Linux install', () => {
        expect(get).toMatch(
            /Windows \(in testing\) ?Download the Setup program from the latest release/,
        );
        expect(get).toContain(
            `curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/${support.release}/deploy/linux/install.sh | sh`,
        );
        expect([...doc.querySelectorAll('#install a')].map(a => a.getAttribute('href'))).toContain(
            LINUX_BY_HAND_URL,
        );
    });

    it.skipIf(!tagExists)('SITE-13: the release the line names holds the installer', () => {
        expect(atTag(['ls-tree', '-r', '--name-only', support.release, 'deploy/linux'])).toContain(
            'deploy/linux/install.sh',
        );
    });

    it('SITE-14: takes the first time a question a step, in order, with no minutes promised', () => {
        const [first] = faqGroups(support, APP);
        expect(first.questions.map(q => q.id)).toEqual(['install', 'connect', 'start', 'maps']);
        /* one code to scan, then eight digits to type (PAIRING-141) */
        expect(answer('connect')).toMatch(
            /Connect a phone or tablet.*Add a device, and type its eight digits/,
        );
        expect(web).toContain('Type this code when it asks');
        expect(first.questions.map(q => answer(q.id)).join(' ')).not.toMatch(/\d+ minutes/i);
    });

    it('SITE-21: says it asks to build the maps, and builds them while you play', () => {
        const step = answer('maps');
        expect(step).toMatch(/It asks first, and shows which files it will read/);
        expect(step).toMatch(/Press Build maps and keep playing\. The place you’re in comes first/);
        expect(step).toMatch(/Pressed Not now\? Open Settings, then Supported games/);
        /* the criteria it rests on, still promised by the app */
        const map = read('docs/specs/map.md');
        expect(map).toMatch(
            /\*\*MAP-51\*\* A build starts with the part for the place the player is in/,
        );
        expect(map).toMatch(
            /\*\*MAP-86\*\* A build the PC starts by itself, or one the player starts/,
        );
        expect(read('docs/specs/first-run.md')).toMatch(
            /\*\*FIRSTRUN-10\*\* When a game is being read[^:]*Mabel asks: "Build the maps for/,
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

    it('SITE-14: every label it quotes is in the app’s source, or in the installer’s', () => {
        const quoted = [...doc.querySelectorAll('.faq b')].map(b => words(b));
        expect(quoted.length).toBeGreaterThan(8);
        const known = [...APP_WORDS, ...INSTALLER_WORDS];
        for (const q of quoted) expect(known, q).toContain(q);
        for (const w of APP_WORDS) expect(web, `"${w}" is not in the app's source`).toContain(w);
        const installer =
            read('deploy/windows/Mabel.iss') + read('deploy/windows/README-tester.md');
        for (const w of INSTALLER_WORDS) expect(installer, w).toContain(w);
        expect(answer('install')).toMatch(/Press More info, then Run anyway/);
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
    const reads = sectionOf('docs/safety.md', 'What it reads');
    const fetches = sectionOf('docs/safety.md', 'What it fetches');
    const leaves = sectionOf('docs/safety.md', 'What else leaves your PC');
    const checked = sectionOf('docs/safety.md', 'How updates are checked');

    it('SITE-15: the document says only what the updater and the release do', () => {
        const page = [reads, fetches, leaves, checked, words(doc.body)].join(' ');
        /* what a question sends, in the principles' own words (CHAT-28) */
        expect(leaves).toMatch(/your notes from every area, and the last messages of the chat/);
        expect(leaves).toMatch(/don't keep passwords or keys in notes/);
        expect(checked).toMatch(/The Windows installer itself is not signed yet/);
        expect(checked).toMatch(/installs only a build whose signature checks out/);
        /* the install line verifies before it lists or unpacks the tarball */
        expect(checked).toMatch(/checks the release's signature before it opens the download/);
        expect(checked).toMatch(/download you unpack by hand has a checksum/);
        const line = read('deploy/linux/install.sh');
        const verifies = line.indexOf(
            'SIGNED="$("$WORK/node/bin/node" "$WORK/raw/verify-release.mjs"',
        );
        expect(verifies).toBeGreaterThan(0);
        expect(verifies).toBeLessThan(line.indexOf('tar -tvzf'));
        /* the updater is the Windows build's alone */
        expect(checked).toMatch(/Linux: Mabel doesn't update itself/);
        expect(read('docs/specs/updates.md')).toMatch(
            /\*\*UPDATES-08\*\* The updater exists only in the tester's build/,
        );
        expect(page).not.toMatch(/Every release is signed/);
        expect(page).not.toMatch(/your progress, your notes and your questions/);
        expect(read('.github/workflows/release.yml')).toMatch(/sha256/);
    });

    it('SITE-15: says it only reads the game, as the code does it', () => {
        expect(reads).toMatch(/Mabel only reads the game you play/);
        expect(reads).toMatch(
            /opens only RetroArch and DuckStation, and the PC games on Mabel's own list, once you've said yes to that game/,
        );
        expect(reads).toMatch(
            /`mabel drive`, which tests plugins\. It can press keys into a window, send RetroArch a command, pause a program, write to the memory of an emulator it starts itself, and put a save into an emulator's own profile/,
        );
        expect(reads).toMatch(
            /project rule, none of Mabel's plugins is for a game with anti-cheat/,
        );
        expect(reads).toMatch(/not a check in the code/);
        expect(reads).not.toMatch(/never touches a game you are running/);
        expect(reads).not.toMatch(/never reads a game that has anti-cheat/);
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
        expect(leaves).toMatch(/no sign-up and no login/);
        const list = read('docs/safety.md')
            .split('\n## ')[2]
            ?.match(/^- \*\*/gm);
        expect(list).toHaveLength(8);
        /* the checks are once a day on every build, and a plugin with a Windows PC game is not asked (PLUGINS-102) */
        expect(fetches).toMatch(/At most once a day \(a minute after it starts/);
        expect(fetches).toMatch(/not asked at all: its newer version comes with a new Mabel/);
        expect(fetches).not.toMatch(/tester build/);
        expect(read('packages/daemon/src/install/update-timers.ts')).not.toMatch(/testerBuild/);
        /* the pinned downloads: two, one per game (the plugin manifest of the tracked fixture) */
        const manifest = JSON.parse(
            read('tests/fixtures/plugin-manifests/shipofharkinian.json'),
        ) as {
            games: { downloads?: unknown[] }[];
        };
        expect(manifest.games.map(g => g.downloads?.length ?? 0)).toEqual([1, 1]);
        expect(fetches).toMatch(/only Ship of Harkinian has any, two, one per game/);
        expect(fetches).toMatch(/Majora's Mask's source/);
        expect(fetches).not.toMatch(/\bMB\b/);
        /* the plugin zips and the developer command's emulator download are on the list */
        expect(fetches).toMatch(/it fetches the zip the manifest names/);
        expect(fetches).toMatch(/mabel drive`[^.]*asked to run a game in BizHawk/);
        expect(fetches).toMatch(/`drive tas` or `drive attract` with `--emulator bizhawk`/);
        /* the plugins chosen when installing, fetched at the start (PLUGINS-64, 65) */
        expect(fetches).toMatch(
            /plugins you chose when installing\. When it starts, Mabel fetches/,
        );
        expect(fetches).toMatch(/tries again up to five times/);
        expect(RETRY_WAITS_MS).toHaveLength(5);
        /* the install line's own */
        expect(fetches).toMatch(/Node, which Mabel runs on, from nodejs\.org/);
        expect(read('deploy/linux/install.sh')).toMatch(/https:\/\/nodejs\.org\/dist/);
        expect(read('packages/drive/src/common/bizhawk-install.ts')).toMatch(
            /io\.download\(url, zip\)/,
        );
        expect(fetches).toMatch(/every fetch we know of/);
        expect(fetches).toMatch(/once a day/);
        expect(fetches).toMatch(/internet address/);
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

    it('SITE-15: the short answers name each exception themselves', () => {
        const data = answer('data');
        expect(data).toMatch(/^No, unless you use Chat or send us a problem report\./);
        expect(data).toMatch(
            /your questions, your progress, what’s around you and all your notes\. Don’t keep passwords in notes/,
        );
        expect(data).toMatch(/only when you send it, and you can read it first/);
        expect(data).toMatch(
            /downloads plugins, updates and a few other files.*shows the other end your internet address/,
        );
        const safe = answer('safe');
        expect(safe).toMatch(/It only looks at your game/);
        expect(safe).toMatch(/our rule, not a check in the app/);
        expect(safe).toMatch(
            /Our test tool can change a running game, but it isn’t in what you install/,
        );
        expect(safe).not.toMatch(/never reads a game|can’t get banned/i);
        expect(answer('cost')).toMatch(/^No account, and it’s free/);
        expect(answer('updates')).toMatch(
            /if you turn that on\. On Linux, run the install line again/,
        );
        const hrefs = [...doc.querySelectorAll('.faq a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual(expect.arrayContaining(Object.values(SAFETY_URL)));
    });

    it('SITE-15: says of the Steam Deck only that nobody has tried a real one', () => {
        expect(answer('steam-deck')).toMatch(
            /^We don’t know yet\. We haven’t tried it on a real one/,
        );
        expect(answer('steam-deck')).toMatch(/so it may work/);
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

    it('SITE-20: was read against the plugin the Mabel release brings, or a later one', () => {
        const pinned = support.plugins.find(p => p.id === 'shipofharkinian')?.version ?? '';
        expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
        expect(
            READ_AGAINST.localeCompare(pinned, 'en', { numeric: true }),
            `the release brings the plugin at ${pinned}, and the page's lists were read against ${READ_AGAINST}: see READ_AGAINST in tools/site/soh.mjs`,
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
            soh.querySelector('#report a[href$="mabelguide-shipofharkinian/issues"]'),
        ).not.toBeNull();
    });
});

describe('the AI statement', () => {
    const full = sectionOf('docs/how-ai-is-used.md', 'How AI is used here');

    it('SITE-17: the statement says what Claude did, what the maintainer does, and what to check', () => {
        for (const said of [
            /^How AI is used here Most of Mabel is written with AI/,
            /written with Claude Code, Anthropic's coding assistant/,
            /as of \d+ \w+ \d{4} \(main at [0-9a-f]+\), [\d,]+ of this repository's [\d,]+ commits/,
            /Co-Authored-By: Claude/,
            /Ryan Powell, directs the work, owns the project, and is responsible for what ships/,
            /approves each release on GitHub/,
            /a bug fix is meant to come with a test that fails without it/,
            /CI runs them on every push to main and every pull request/,
            /Every night, mutation tests change the code to find tests that cannot fail/,
            /known warnings are counted, and a change that raises a count is refused/,
            /checked for known security problems and for its licence, on the same runs and again every night/,
            /Every night, broken and random input is fed/,
            /AI has audited the whole of this repository for security, on dates we list/,
            /written text has not been compared yet/,
            /a test fails if a criterion has no test naming it/,
            /read by separate review agents with their own checklists/,
            /memory addresses are never guessed/,
            /No game's files, art or text are committed/,
            /not mean the code is free of mistakes or has been audited by anyone outside/,
            /hint chat is an AI too, and can be wrong/,
        ])
            expect(full).toMatch(said);
    });

    it('SITE-17: the answer says the same in short, with no link', () => {
        const ai = answer('ai');
        expect(ai).toMatch(
            /^Yes\. It’s written with Claude Code, an AI assistant, under the supervision of its maintainer, Ryan Powell, with their guidance and experience\./,
        );
        expect(ai).toMatch(
            /Nobody outside the project has audited it, and it can still have mistakes/,
        );
        expect(doc.querySelectorAll('#ai a')).toHaveLength(0);
        for (const text of [full, ai]) expect(text).not.toMatch(/\b(he|she|his|her|him)\b/i);
    });

    it('SITE-36: the repository holds at least as many tests as the answer says', () => {
        const said = /More than ([\d,]+) automatic tests/.exec(answer('ai'))?.[1];
        const floor = Number(said?.replaceAll(',', ''));
        expect(floor).toBeGreaterThan(0);
        /* tests as written: one that runs over a table counts once, so a run has more */
        const written = execFileSync(
            'git',
            ['grep', '-hE', '^ *(it|test)(\\.[a-zA-Z]+)?\\(', '--', '*.test.ts', '*.test.tsx'],
            { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
        );
        expect(written.trim().split('\n').length).toBeGreaterThan(floor);
    });

    it('SITE-36: each check the answer names has its run in the repository', () => {
        const ai = answer('ai');
        const workflow = (name: string) => read(`.github/workflows/${name}.yml`);
        const nightly = /schedule:\s+- cron: '\d+ \d+ \* \* \*'/;
        const ci = workflow('ci');
        expect(ci).toMatch(/push:\s+branches: \[main\]\s+pull_request:/);

        expect(ai).toMatch(/automatic tests on every change/);
        expect(ci).toMatch(/run: yarn test /);
        expect(ai).toMatch(/Strict code rules \(linting\) on every change/);
        expect(ci).toMatch(/run: yarn typecheck/);
        expect(ci).toMatch(/run: yarn lint:caps/);
        expect(ai).toMatch(/A nightly audit: dependency checks for known security problems/);
        expect(workflow('audit')).toMatch(nightly);
        expect(workflow('audit')).toMatch(/yarn audit:deps/);
        /* its nightly run hasn't passed yet (#1121), so the answer doesn't name it */
        expect(ai).not.toMatch(/mutation/i);
        expect(ai).toMatch(/Separate AI reviews of risky changes before they go in/);
        expect(read('.claude/rules/pull-requests.md')).toMatch(/this session, every lens/);
    });

    it('SITE-36: the spec holds the mutation tests’ line back until their nightly run has passed', () => {
        const before = sectionOf('docs/specs/site.md', 'Before the site is published');
        expect(before).toMatch(/names no mutation tests until their nightly run has passed/);
        expect(before).toMatch(/#1121/);
    });
});
