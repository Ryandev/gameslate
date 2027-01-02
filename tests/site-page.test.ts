// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../tools/brand.mjs';
import { renderGamePage } from '../tools/site/game-page.mjs';
import { siteGames } from '../tools/site/games.mjs';
import { BROWSERS, DEMO_MB, PLUGIN_COMMAND, renderSitePage } from '../tools/site/page.mjs';
import { notReady } from '../tools/site/ready.mjs';
import { renderFaqPage } from '../tools/site/faq.mjs';
import { getPopup, offeredVersion } from '../tools/site/get.mjs';
import { byName, parseNotes } from '../tools/release-notes.mjs';
import * as shell from '../tools/site/shell.mjs';
import { renderSohPage } from '../tools/site/soh.mjs';
import { readSupport } from '../tools/site/support.mjs';
import { PRESS, renderWarningPage } from '../tools/site/warning.mjs';
import { readsEmulatorsOnWindows } from '../tools/site/windows-reads.mjs';
import { ConsentDesk } from '../packages/daemon/src/attach/consent-desk.js';
import { landingPage } from '../packages/daemon/src/tls/landing-page.js';

/* The site's pages as built (docs/specs/site.md): what they say and what they load. */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const support = readSupport();
const APP = { readsEmulators: true };
const { entries } = siteGames(support, APP);
const PAGES: Record<string, string> = {
    'the front page': renderSitePage(support, APP),
    'the questions': renderFaqPage(support, APP),
    'the warning page': renderWarningPage(),
    'the Ship of Harkinian page': renderSohPage(support),
    ...Object.fromEntries(
        entries.map(e => [`${e.title} (${e.system})`, renderGamePage(e, undefined)]),
    ),
};
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (el: Element | null | undefined) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const doc = parse(PAGES['the front page']);
const text = words(doc.body);
const hrefs = [...doc.querySelectorAll('a')].map(a => a.getAttribute('href'));

/* the web app's source without its tests, for the labels a page names */
const web = (() => {
    const files = fs.readdirSync(path.join(ROOT, 'packages/web/src'), {
        recursive: true,
        encoding: 'utf8',
    });
    return files
        .filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f))
        .map(f => read(path.join('packages/web/src', f)))
        .join('\n');
})();

describe("the site's front page", () => {
    it('BROWSER-08: says which browsers it is for, and that Firefox is untested', () => {
        expect(text).toContain(BROWSERS);
        expect(BROWSERS).toMatch(/Chrome, Edge or Safari/);
        expect(BROWSERS).toMatch(/Firefox may work, but we haven’t tested it/);
    });

    it('SITE-01: its first button plays the demo or opens it, and the line its asterisk leads to says what it downloads', () => {
        const [play, link] = doc.querySelectorAll('.go .btn');
        expect(words(play)).toBe('Try it*');
        /* shown only by the script that can play it */
        expect(play?.hasAttribute('hidden')).toBe(true);
        expect(link?.getAttribute('href')).toBe(shell.DEMO_PATH);
        expect(shell.DEMO_PATH).toBe('demo/');
        expect(words(link?.querySelector('.mouse'))).toBe('Try it*');
        expect(words(link?.querySelector('.touch'))).toBe('Watch the demo');
        /* the line is the button's by its asterisk, and by aria for a reader, which hears no asterisk */
        const line = doc.getElementById('demo-is');
        expect(words(line)).toBe(
            `*A real game, live in your browser. No install, no sign-up, ~${DEMO_MB} MB.`,
        );
        for (const b of [play, link]) expect(b?.getAttribute('aria-describedby')).toBe('demo-is');
        for (const e of [play, link?.querySelector('.mouse'), line])
            expect([...(e?.querySelectorAll('[aria-hidden="true"]') ?? [])].map(words)).toContain(
                '*',
            );
        /* a touch screen shows the data line in its place, so its label has no asterisk */
        expect(line?.classList.contains('mouse')).toBe(true);
        expect(text).toContain(`uses about ${DEMO_MB} MB of data`);
    });

    it('SITE-02: the opening says what it is, and names the second screen alone', () => {
        const hero = doc.querySelector('.hero');
        expect(words(hero?.querySelector('h1 + p'))).toBe(
            'Your missing game guide. See where to go and what you’ve missed, without spoilers, as you play along.',
        );
        expect([...doc.querySelectorAll('.hero .cap')].map(c => words(c))).toEqual([
            `${PRODUCT_NAME} on your second screen`,
        ]);
    });

    it('SITE-02: names macOS only to say no and why, and never claims nothing leaves without naming Chat', () => {
        const mac = [...doc.querySelectorAll('.works tr')].filter(r => /mac ?os/i.test(words(r)));
        expect(mac.map(r => words(r.querySelector('.ans')))).toEqual(['No']);
        expect(words(mac[0])).toMatch(/Apple stops one app from reading another/);
        expect(words(mac[0])).toMatch(/A Mac can still be your second screen/);
        expect(text.match(/mac ?os/gi)).toHaveLength(1);
        const works = words(doc.getElementById('works'));
        expect(works).toMatch(/Linux.*Yes.*Windows.*Testing/);
        const unqualified = text
            .split(/(?<=[.!?])\s+/)
            .filter(s => /nothing\b[^.]*\bleaves|sends nothing/i.test(s))
            .filter(s => !/\bChat\b|leaves this page/.test(s));
        expect(unqualified).toEqual([]);
    });

    it('SITE-03: one button gets it, the release with scripts off, and it links the source', () => {
        const get = [...doc.querySelectorAll('#install li a.btn')];
        expect(get.map(a => [words(a), a.id, a.getAttribute('href')])).toEqual([
            [`Get ${PRODUCT_NAME}`, 'get', shell.RELEASES_URL],
        ]);
        expect(words(doc.querySelector('#install small'))).toBe(
            'For Linux and Windows. Windows is in testing.',
        );
        expect(words(parse(PAGES['the questions']).querySelector('#linux + ol code'))).toMatch(
            /^curl .*install\.sh \| sh$/,
        );
        expect(hrefs).toContain(shell.REPO_URL);
        expect(hrefs).toContain(shell.DISCORD_URL);
    });

    it('SITE-67: "Play" says that on Linux the game is started through Mabel, and links the answer that gives both lines', () => {
        const play = [...doc.querySelectorAll('#install li')].at(-1);
        expect(words(play?.querySelector('small'))).toBe('On Linux, start it through Mabel.');
        const href = play?.querySelector('small a')?.getAttribute('href');
        expect(href).toBe(`${shell.FAQ_PATH}#start`);
        const answer = parse(PAGES['the questions']).getElementById('start');
        const lines = [...(answer?.querySelectorAll('li code') ?? [])].map(words);
        expect(lines).toContain('~/.local/bin/mabel run -- %command%');
        expect(lines).toContain('~/.local/bin/mabel run --');
    });

    it('SITE-22: reads whole with no script: every control that needs one is hidden in the page', () => {
        for (const b of doc.querySelectorAll('button')) {
            const inside = b.closest('[hidden], dialog, .pctl');
            expect(inside, words(b) || b.getAttribute('aria-label') || '').not.toBeNull();
        }
        expect(read('tools/site/browser/site.css')).toMatch(
            /\.touch,\s*\.only-wide,\s*\.pctl,[^{]*\{\s*display: none/,
        );
        /* the help's three tabs are all there, each under its name */
        expect(
            [...doc.querySelectorAll('.panels > div')].map(p => words(p.querySelector('.ptitle'))),
        ).toEqual(['Fix a problem', 'Good to know', 'Does it work with…?']);
        expect([...doc.querySelectorAll('.panels .off')]).toEqual([]);
    });

    it('SITE-29: the way to the FAQ is Quick answers’ own button, and nowhere else on the page', () => {
        const ways = [...doc.querySelectorAll('main a[href="faq/"]')];
        expect(ways.map(a => [words(a), a.closest('section')?.id])).toEqual([
            ['Read the FAQ', 'help'],
        ]);
        expect(
            [...doc.querySelectorAll('#safe .more a')].map(a => [words(a), a.getAttribute('href')]),
        ).toEqual([
            ['Read our principles', shell.PRINCIPLES_URL],
            ['Read the code', shell.REPO_URL],
        ]);
    });

    it('SITE-29: Quick answers names the app’s own labels, and each tab has its address', () => {
        expect(
            [...doc.querySelectorAll('.htabs button')].map(b => b.getAttribute('aria-controls')),
        ).toEqual(['fix', 'know', 'works']);
        const named = [...doc.querySelectorAll('#install li b, #help td b')].map(b => words(b));
        expect(named).toEqual(
            expect.arrayContaining([
                'Connect a phone or tablet',
                'Add a device',
                'Supported games',
                'Build',
                'Keep the screen awake',
            ]),
        );
        for (const n of named) expect(web, n).toContain(n);
        expect(web).toContain('Add plugin');
        expect(text).toContain('Add plugin');
    });

    it('SITE-07: the command that starts a plugin is the sdk’s own', () => {
        expect(read('packages/sdk/README.md')).toContain(PLUGIN_COMMAND);
        expect(words(doc.querySelector('.code pre'))).toBe(PLUGIN_COMMAND);
    });
});

describe('every page of the site', () => {
    it.each(Object.entries(PAGES))(
        'SITE-04: %s has its policy first, runs and loads the site’s own files only, and sends no referrer',
        (_, html) => {
            const page = parse(html);
            const head = page.head.firstElementChild;
            expect(head?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
            const csp = head?.getAttribute('content') ?? '';
            expect(csp).toBe(shell.SITE_CSP);
            expect(csp).toMatch(/^default-src 'none'/);
            expect(csp).not.toMatch(/https?:|\*|unsafe/);
            for (const s of page.querySelectorAll('script')) {
                expect(s.textContent).toBe('');
                expect(s.getAttribute('src')).toMatch(/^(\.\.\/)*[a-z]+\.js$/);
            }
            /* neither would the policy allow */
            expect(page.querySelectorAll('style, [style]')).toHaveLength(0);
            expect(html).not.toMatch(/\son[a-z]+=/i);
            for (const el of page.querySelectorAll('[src], [poster], link[href]'))
                for (const name of ['src', 'poster'])
                    expect(el.getAttribute(name) ?? '').not.toMatch(/^(https?:)?\/\//);
            for (const a of page.querySelectorAll('a[href^="http"]'))
                expect(a.getAttribute('rel')).toContain('noreferrer');
        },
    );

    it.each(Object.entries(PAGES))(
        'SITE-27: on %s a link to a section finds it there',
        (_, html) => {
            const page = parse(html);
            const own = [...page.querySelectorAll('a[href^="#"]')].map(
                l => l.getAttribute('href') ?? '',
            );
            expect(own).toContain('#main');
            expect(own.filter(h => !page.getElementById(h.slice(1)))).toEqual([]);
        },
    );

    it.each(Object.entries(PAGES))('SITE-30: %s keeps the house style', (_, html) => {
        const page = parse(html);
        const all = words(page.body);
        expect(all).not.toMatch(/promise/i);
        expect(all).not.toMatch(/last updated|updated on/i);
        /* a game's own name may end as it likes */
        for (const h of page.querySelectorAll('h1:not(#game-title), h2, h3'))
            expect(words(h)).not.toMatch(/\.$/);
        expect(page.querySelectorAll('h1')).toHaveLength(1);
        expect(all).not.toMatch(/undefined|\[object|NaN/);
    });

    it('SITE-34: every link to a question names one that is there, and none names the old page', () => {
        const faq = parse(PAGES['the questions']);
        const links = Object.values(PAGES).flatMap(html =>
            [...parse(html).querySelectorAll('a')].map(a => a.getAttribute('href') ?? ''),
        );
        expect(links.filter(h => /(^|\/)details\//.test(h))).toEqual([]);
        const asked = links.filter(h => /^(\.\.\/)*faq\//.test(h));
        expect(asked).toContain('faq/');
        const ids = asked.filter(h => h.includes('#')).map(h => h.split('#')[1]);
        for (const id of ids) expect(faq.querySelector(`.faq details [id="${id}"]`)).not.toBeNull();
    });

    it('SITE-06: the font is served by the site, with its licence, and the sheet asks nobody else', () => {
        const css = read('tools/site/browser/site.css');
        const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
        expect(urls.length).toBeGreaterThan(2);
        for (const u of urls) expect(fs.existsSync(path.join(ROOT, 'tools/site', u)), u).toBe(true);
        expect(read('tools/site/fonts/OFL.txt')).toMatch(/SIL OPEN FONT LICENSE/i);
    });

    it('SITE-23: under another name, no page keeps the old one but in addresses, commands and files', () => {
        expect(shell.NAME).toBe(PRODUCT_NAME);
        const script = `
            const { renderSitePage } = await import('./tools/site/page.mjs');
            const { renderFaqPage } = await import('./tools/site/faq.mjs');
            const { renderSohPage } = await import('./tools/site/soh.mjs');
            const { renderWarningPage } = await import('./tools/site/warning.mjs');
            const { renderGamePage } = await import('./tools/site/game-page.mjs');
            const { siteGames } = await import('./tools/site/games.mjs');
            const { readSupport } = await import('./tools/site/support.mjs');
            const support = readSupport();
            const app = { readsEmulators: true };
            console.log(JSON.stringify([
                renderSitePage(support, app), renderFaqPage(support, app), renderSohPage(support),
                renderWarningPage(), renderGamePage(siteGames(support, app).entries[0]),
            ]));`;
        const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            cwd: ROOT,
            encoding: 'utf8',
            env: { PATH: process.env.PATH, MABEL_SITE_NAME: 'Othername' },
            maxBuffer: 64 * 1024 * 1024,
        });
        const pages: string[] = JSON.parse(out);
        expect(pages).toHaveLength(5);
        for (const html of pages) {
            const page = parse(html);
            expect(page.title).toMatch(/Othername/);
            for (const code of page.querySelectorAll('code, pre')) code.remove();
            const shown = [
                words(page.body),
                page.title,
                ...[...page.querySelectorAll('[alt], [aria-label], [content]')].map(e =>
                    ['alt', 'aria-label', 'content'].map(n => e.getAttribute(n) ?? '').join(' '),
                ),
            ].join(' ');
            expect(shown.match(/.{30}Mabel.{20}/g) ?? []).toEqual([]);
        }
    });
});

describe('the popup that gets it', () => {
    const popup = (html: string) => {
        const held = parse(html).querySelector<HTMLTemplateElement>('#get-popup');
        if (!held) throw new Error('no popup in the page');
        return held.content;
    };
    const shown = popup(PAGES['the front page']);
    const version = support.release.slice(1);
    const at = (rel: string) => `https://github.com/mabelguide/mabelguide/${rel}`;

    /* a repo with the notes of two releases, the second main's own */
    const withRepo = (check: (root: string) => void) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-site-get-'));
        try {
            fs.mkdirSync(path.join(root, 'release-notes'));
            const put = (rel: string, body: string) => fs.writeFileSync(path.join(root, rel), body);
            put('package.json', '{"version":"9.1.0"}');
            put(
                'release-notes/9.0.0.md',
                '# T\n\nDo this first: Unpack <it>.\n\n## The Map\n\n- It opens.\n\n## Chat & more\n\n- One.\n- Two.\n\nLeft out: a: b\nLessons: c\n',
            );
            put('release-notes/9.1.0.md', "# T\n\nNothing you'll notice: a rename.\n");
            check(root);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    it('SITE-50: installs the release the support data names, by its own files', () => {
        expect(words(shown.querySelector('h1'))).toBe(`Get ${PRODUCT_NAME} ${version}`);
        expect([...shown.querySelectorAll('h2')].map(words)).toEqual(['Install', 'What’s new']);
        expect([...shown.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
            at(`releases/download/v${version}/Mabel-${version}-Setup.exe`),
            at(`releases/tag/v${version}`),
        ]);
        for (const a of shown.querySelectorAll('a'))
            expect(a.getAttribute('rel')).toContain('noreferrer');
        const line = words(shown.querySelector('.line code'));
        expect(read('README.md').split('\n')).toContain(line);
        expect(words(parse(PAGES['the questions']).querySelector('#linux + ol code'))).toBe(line);
        expect(words(shown.querySelector('h3 small'))).toBe('in testing');
        expect(shown.textContent).toContain('click More info, then Run anyway');
    });

    it('SITE-50: says what is new in the words of that release’s notes, and asks for nothing', () => {
        const { sections } = parseNotes(read(`release-notes/${version}.md`));
        expect(sections.length).toBeGreaterThan(3);
        const said = [...shown.querySelectorAll('.new ~ h3')].map(h => ({
            name: words(h),
            bullets: [...(h.nextElementSibling?.children ?? [])].map(words),
        }));
        /* in the order of its page on GitHub: by name */
        expect(said).toEqual(byName(sections));
        expect(shown.querySelectorAll('img, iframe, link, script, style, [style]')).toHaveLength(0);
        expect(shown.textContent).not.toMatch(/Left out|Lessons|promise/i);
    });

    it('SITE-50: takes only a release’s name, puts the headings in the order GitHub has, and shows what to do first or that there is nothing', () => {
        withRepo(root => {
            const first = popup(getPopup('v9.0.0', root));
            expect(words(first.querySelector('.new + p'))).toBe('Do this first: Unpack <it>.');
            expect([...first.querySelectorAll('.new ~ h3')].map(words)).toEqual([
                'Chat & more',
                'The Map',
            ]);
            expect(first.textContent).not.toMatch(/Left out|Lessons/);
            for (const name of ['9.0.0', 'v9.0', 'v9.0.0"><b>'])
                expect(() => offeredVersion(name, root)).toThrow(/names no release/);
            /* never published so (SITE-52) */
            expect(words(popup(getPopup('main', root)).querySelector('.new + p'))).toBe(
                'Nothing you’ll notice: a rename.',
            );
        });
    });

    it('SITE-51: the icons at the top and the foot of every page lead to it', () => {
        for (const [name, html] of Object.entries(PAGES)) {
            const ways = [
                ...parse(html).querySelectorAll(
                    `:is(header, footer) nav a[aria-label="Get ${PRODUCT_NAME}"]`,
                ),
            ].map(a => a.getAttribute('href') ?? '');
            expect(ways, name).toHaveLength(2);
            for (const href of ways) expect(href, name).toMatch(/^(\.\/|(\.\.\/)*)#get$/);
        }
    });
});

describe('the page about the warning', () => {
    const page = parse(PAGES['the warning page']);

    it('SITE-27: names what to press as the app’s own page for a new device does', () => {
        const appAt = (namedHost: string | null) =>
            words(
                parse(
                    landingPage({
                        authorityName: `${PRODUCT_NAME} on gaming-pc`,
                        host: 'gaming-pc.local:4311',
                        hostname: 'gaming-pc.local',
                        namedHost,
                    }),
                ).body,
            );
        const app = appAt(null);
        /* an iPhone that scanned the code is on the PC's address, and goes to its name first */
        expect(appAt('gaming-pc.local:4311')).toMatch(/One more tap: iPhone and iPad.*Continue/);
        expect(PRESS.apple[0]).toMatch(/“One more tap”, tap <strong>Continue<\/strong>/);
        const bold = [...page.querySelectorAll('ol strong')].map(b => words(b));
        expect(bold.length).toBeGreaterThan(12);
        for (const b of bold)
            expect(app.toLowerCase(), b).toContain(b.toLowerCase().replace(/’/g, "'"));
        /* iPhone asks twice, and ends with Done */
        expect(PRESS.apple.join(' ').match(/<strong>Install<\/strong>/g)).toHaveLength(2);
        expect(app).toMatch(/Tap Install, enter your passcode, tap Install again, then Done/);
    });

    it('SITE-27: says what comes next, why, when to stop and how to undo it', () => {
        const all = words(page.body);
        expect(all).toMatch(/then says Pair this device/);
        expect(read('packages/web/src/panels/UnpairedPage.tsx')).toContain('Pair this device');
        expect(all).toMatch(/press Add a device, and type the eight digits/);
        for (const h of ['Why does it happen?', 'When should I stop?', 'Can I undo it?'])
            expect([...page.querySelectorAll('h2')].map(x => words(x))).toContain(h);
        expect(
            parse(PAGES['the front page']).querySelector('#fix a[href="warning.html"]'),
        ).not.toBeNull();
    });
});

describe('whether it may be published', () => {
    const fine = {
        readsEmulators: true,
        missingPictures: [],
    };

    it('SITE-28: only once Windows reads PlayStation games, with the tabs’ pictures', () => {
        expect(notReady(fine)).toEqual([]);
        expect(notReady({ ...fine, readsEmulators: false })[0]).toMatch(/PlayStation/);
        expect(notReady({ ...fine, missingPictures: ['tab-map.webp'] })[0]).toMatch(
            /tab-map\.webp/,
        );
    });

    it('SITE-28: the Pages workflow asks before it builds what main publishes', () => {
        const pages = read('.github/workflows/pages.yml');
        const asks = pages.indexOf('node tools/site/ready.mjs');
        expect(asks).toBeGreaterThan(0);
        expect(asks).toBeLessThan(pages.indexOf('run: yarn build:demo'));
        expect(pages.slice(0, asks)).toMatch(/if: github\.ref == 'refs\/heads\/main'\s+run: $/);
    });

    it('SITE-11, SITE-28: the answer is the app’s own, and a decision that lost it stops the build', async () => {
        expect(await readsEmulatorsOnWindows()).toBe('fromEmulator' in ConsentDesk.prototype);
        expect(await readsEmulatorsOnWindows()).toBe(true);
        await expect(
            readsEmulatorsOnWindows(path.join(ROOT, 'packages/daemon/src/brand.ts')),
        ).rejects.toThrow(/no ConsentDesk/);
    });
});
