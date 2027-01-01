// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES_LIST_URL } from '../packages/web/src/settings/appConfig.js';
import { renderFaqPage } from '../tools/site/faq.mjs';
import { gamePath, renderGamePage } from '../tools/site/game-page.mjs';
import { siteGames } from '../tools/site/games.mjs';
import { renderSitePage } from '../tools/site/page.mjs';
import * as shell from '../tools/site/shell.mjs';
import { SHORT, renderShortPage } from '../tools/site/short.mjs';
import { sohPages } from '../tools/site/soh.mjs';
import { readSupport } from '../tools/site/support.mjs';
import { renderWarningPage } from '../tools/site/warning.mjs';

/* Where the site is, and that it is right there and where it was (docs/specs/site.md, SITE-57 to 59). */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

/* the address until 2027-01-01; GitHub sends it on, so a Mabel already installed may use it, and no page does */
const OLD = 'mabelguide.github.io';
/* what tells of the old address: the rename's record, the spec, releases that are out, and this test */
const MAY_NAME_OLD = [
    'docs/specs/site.md',
    'release-notes',
    'tests/rename-to-mabel.test.ts',
    'tests/site-address.test.ts',
    'tools/rename-to-mabel.mjs',
];

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer repo */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/** Each tracked or new file that names `address`, but for `but`. */
function filesNaming(
    address: string,
    { root, but, env = process.env }: { root: string; but: string[]; env?: NodeJS.ProcessEnv },
): string[] {
    const not = but.map(p => `:(top,exclude)${p}`);
    try {
        return execFileSync(
            'git',
            ['grep', '--untracked', '-l', '-I', '-i', '-F', '-e', address, '--', '.', ...not],
            { cwd: root, encoding: 'utf8', env },
        )
            .split('\n')
            .filter(Boolean)
            .sort();
    } catch (err) {
        /* git grep exits 1 when nothing matches: the passing case. */
        if (err instanceof Error && 'status' in err && err.status === 1) return [];
        throw err;
    }
}

const support = readSupport();
const APP = { readsEmulators: true };
const PAGES: Record<string, string> = {
    '': renderSitePage(support, APP),
    [shell.FAQ_PATH]: renderFaqPage(support, APP),
    [shell.WARNING_PATH]: renderWarningPage(),
    ...Object.fromEntries(
        Object.entries(sohPages(support)).map(([file, html]) => [
            file.replace(/index\.html$/, ''),
            html,
        ]),
    ),
    ...Object.fromEntries(
        siteGames(support, APP).entries.map(e => [gamePath(e), renderGamePage(e, undefined)]),
    ),
    ...Object.fromEntries(SHORT.map(s => [s.path, renderShortPage(s)])),
};

/** Every address a page names, in its links, pictures, scripts and templates. */
function addressesOn(html: string): string[] {
    const page = parse(html);
    const parts = [page, ...[...page.querySelectorAll('template')].map(t => t.content)];
    return parts.flatMap(part =>
        [...part.querySelectorAll('[href], [src], [poster], [srcset]')].flatMap(el => [
            ...['href', 'src', 'poster'].flatMap(name => el.getAttribute(name) ?? []),
            ...(el.getAttribute('srcset') ?? '')
                .split(',')
                .flatMap(s => s.trim().split(/\s+/)[0] || []),
        ]),
    );
}
const goesTo = (html: string) =>
    parse(html)
        .querySelector('meta[http-equiv="refresh"]')
        ?.getAttribute('content')
        ?.match(/^0; url=(.+)$/)?.[1];

describe("the site's address", () => {
    it('SITE-57: is named once, and the app and the README use it', () => {
        expect(shell.SITE_URL).toBe('https://playwithmabel.com/');
        expect(GAMES_LIST_URL).toBe(`${shell.SITE_URL}#games`);
        expect(read('README.md')).toContain(`[Website](${shell.SITE_URL})`);
        expect(read('docs/development.md')).toContain(`(${shell.SITE_URL})`);
        const own = filesNaming(new URL(shell.SITE_URL).host, {
            root: ROOT,
            but: ['docs', '*.md'],
        });
        expect(own.filter(f => !/\.test\.tsx?$/.test(f))).toEqual([
            'packages/web/src/settings/appConfig.ts',
            'tools/site/shell.mjs',
        ]);
    });

    it('SITE-57: nothing names the old one, but for what tells of it', () => {
        expect(filesNaming(OLD, { root: ROOT, but: MAY_NAME_OLD })).toEqual([]);
        for (const [at, html] of Object.entries(PAGES)) expect(html, at).not.toContain(OLD);
    });

    it('SITE-57: the search for the old one sees a new file, as well as a tracked one', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-site-address-'));
        try {
            execFileSync('git', ['init', '-q', dir], { env: outsideGit });
            for (const name of ['tracked.md', 'new.ts', 'allowed.md'])
                fs.writeFileSync(path.join(dir, name), `https://${OLD}/mabelguide/#games\n`);
            execFileSync('git', ['-C', dir, 'add', 'tracked.md'], { env: outsideGit });
            expect(filesNaming(OLD, { root: dir, but: ['allowed.md'], env: outsideGit })).toEqual([
                'new.ts',
                'tracked.md',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it.each([shell.SITE_URL, 'https://example.test/mabelguide/'])(
        'SITE-58: every address of its own on every page stays on the site at %s',
        root => {
            const pages = new Set([...Object.keys(PAGES), shell.DEMO_PATH]);
            const named = Object.entries(PAGES).flatMap(([at, html]) =>
                addressesOn(html)
                    .filter(a => !/^[a-z]+:/i.test(a))
                    .map(address => ({
                        at,
                        address,
                        url: new URL(address, new URL(at, root)).href.split('#')[0] ?? '',
                    })),
            );
            expect(new Set(named.map(n => n.at)).size).toBe(Object.keys(PAGES).length);
            expect(named.filter(n => n.address.startsWith('/'))).toEqual([]);
            expect(named.filter(n => !n.url.startsWith(root))).toEqual([]);
            /* a page is one that is built; a file of the site is the browser check's to find */
            const toPages = named.filter(n => n.url === root || n.url.endsWith('/'));
            expect(toPages.filter(n => !pages.has(n.url.slice(root.length)))).toEqual([]);
        },
    );

    it('SITE-58: the sheet, the scripts and the demo name no address from the root of a domain', () => {
        const css = read('tools/site/browser/site.css');
        const urls = [...css.matchAll(/url\(["']?([^"')]+)/g)].map(m => m[1]);
        expect(urls.length).toBeGreaterThan(0);
        expect(urls.filter(u => u?.startsWith('/'))).toEqual([]);
        expect(read('packages/web/vite.config.ts')).toContain(
            "...(mode === 'demo' ? { base: './' } : {})",
        );
    });

    it.each(SHORT.map(s => [s.path, s] as const))(
        'SITE-59: /%s goes on by itself, with no script, and has the same link to press',
        (_, short) => {
            const html = renderShortPage(short);
            const page = parse(html);
            expect(page.querySelectorAll('script')).toHaveLength(0);
            expect(goesTo(html)).toBe(short.goes);
            expect(page.querySelector('main a')?.getAttribute('href')).toBe(short.goes);
        },
    );

    it('SITE-59: the four are the popup, the games, the three steps and the Discord invite, and no other page goes on', () => {
        expect(SHORT.map(s => [s.path, s.goes])).toEqual([
            ['install/', '../#get'],
            ['games/', '../#games'],
            ['help/', '../#install'],
            ['discord/', shell.DISCORD_URL],
        ]);
        const short = new Set(SHORT.map(s => s.path));
        const others = Object.entries(PAGES).filter(([at]) => !short.has(at));
        expect(others.filter(([, html]) => goesTo(html) !== undefined)).toEqual([]);
        /* each place they name is on the front page */
        const places = SHORT.flatMap(s => /^\.\.\/#(.+)$/.exec(s.goes)?.[1] ?? []);
        expect(places).toHaveLength(3);
        const front = parse(PAGES['']);
        expect(places.filter(id => !front.getElementById(id))).toEqual([]);
    });
});
