/*
 * SETTINGS-53 and SETTINGS-824 in the browser: a plugin's credits on its Credits page, and About's row for it.
 * The demo's plugins are pinned releases without credits, so the plugin list the page loads is
 * given credits on its way in (in its own browser context, so the other checks see the real
 * list): an ordinary link, a host at the 100-character cap, a punycode host and a credit with no
 * link. Each host must be shown whole as the address spells it, wrapping rather than cut short,
 * in its own left-to-right run, and every link and the dropdown a fingertip tall.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import { pluginRowProblem } from './ui-check-credits-judge.mjs';
import { openPluginPage, openSettingsPage } from './ui-check-nav.mjs';

const TOUCH_PX = 44;
/* a host at CREDIT_HOST_MAX (packages/sdk/src/plugin-package/credits.ts) */
const HOST_MAX = 100;
const LONG_HOST = `${'long-credit-host-'.repeat(3)}name.shown-whole-and-wrapped-${'x'.repeat(8)}.example.org`;
if (LONG_HOST.length !== HOST_MAX)
    throw new Error(`the long host is ${LONG_HOST.length} characters`);
const CREDITS = [
    {
        name: 'zeldaret/oot',
        for: 'struct layouts and symbol addresses',
        url: 'https://github.com/zeldaret/oot',
    },
    {
        name: 'A site with a long name',
        for: 'the longest host a credit may name',
        url: `https://${LONG_HOST}/`,
    },
    {
        name: 'Punycode site',
        for: 'a host shown as the address spells it',
        url: 'https://xn--80ak6aa92e.com/',
    },
    { name: 'Freedoom project', for: "the demo's levels and art" },
];
const HOSTS = ['github.com', LONG_HOST, 'xn--80ak6aa92e.com'];
const AUTHOR = 'The plugin author';

/** Hands the page the real plugin list with credits on its first plugin; that plugin's name. */
async function withCredits(ctx) {
    let named = null;
    await ctx.route(
        url => url.pathname === '/api/plugins',
        async route => {
            const resp = await route.fetch();
            const body = await resp.json();
            const [first] = body.plugins;
            if (first) {
                Object.assign(first, { author: AUTHOR, credits: CREDITS, notices: true });
                named = first.name;
            }
            await route.fulfill({ response: resp, json: body });
        },
    );
    return () => named;
}

const NAME_WAIT_MS = 10_000;
const NAME_POLL_MS = 100;
async function waitForName(pluginName) {
    for (let waited = 0; waited < NAME_WAIT_MS; waited += NAME_POLL_MS) {
        const name = pluginName();
        if (name) return name;
        await new Promise(resolve => setTimeout(resolve, NAME_POLL_MS));
    }
    return pluginName();
}

/** What a credits list shows, measured in the page: its hosts, its taps, and what clips. */
function measureCredits(list) {
    const box = list.getBoundingClientRect();
    return {
        text: list.textContent,
        hosts: [...list.querySelectorAll('.credit-host')].map(h => {
            const s = window.getComputedStyle(h);
            /* the text's own line boxes: the host is a flex item, one box however many lines */
            const range = document.createRange();
            range.selectNodeContents(h);
            const rects = [...range.getClientRects()];
            return {
                tag: h.tagName,
                dir: h.getAttribute('dir'),
                text: h.textContent,
                lines: rects.length,
                inside: rects.every(r => r.left >= box.left - 1 && r.right <= box.right + 1),
                ellipsis: s.textOverflow === 'ellipsis',
                hidden: s.overflow === 'hidden' || s.whiteSpace === 'nowrap',
            };
        }),
        links: [...list.querySelectorAll('a')].map(a => {
            /* a credit's link takes taps across its whole row; the notices link is its own row */
            const row = (a.closest('.credit') ?? a).getBoundingClientRect();
            a.scrollIntoView({ block: 'center' });
            const r = (a.closest('.credit') ?? a).getBoundingClientRect();
            const hits = y => {
                const hit = document.elementFromPoint(r.left + r.width / 2, y);
                return Boolean(hit) && (hit === a || a.contains(hit));
            };
            return {
                text: a.textContent,
                href: a.getAttribute('href'),
                rel: a.getAttribute('rel'),
                height: row.height,
                /* the row's top and bottom edges, 2 px in, still land on the link */
                edges: hits(r.top + 2) && hits(r.bottom - 2),
            };
        }),
        /* each credit's row, and whether it has a link (the pitch must not depend on it) */
        rows: [...list.querySelectorAll('.credit')].map(c => ({
            linked: Boolean(c.querySelector('a')),
            long: c.textContent.includes('long-credit-host'),
            height: c.getBoundingClientRect().height,
        })),
        hostColour: window.getComputedStyle(list.querySelector('.credit-host')).color,
        forColour: window.getComputedStyle(list.querySelector('.credit-for')).color,
    };
}

/* a row's height may differ by this much between a linked and an unlinked credit */
const PITCH_SLACK_PX = 2;

function checkList(m, { game, where, expect, notices }) {
    const at = `credits in ${where}:`;
    for (const c of CREDITS)
        expect(
            game,
            m.text.includes(c.name) && m.text.includes(c.for),
            `${at} "${c.name}" isn't shown`,
        );
    expect(game, m.text.includes(`By ${AUTHOR}`), `${at} no author line`);
    /* SETTINGS-53 */
    expect(
        game,
        JSON.stringify(m.hosts.map(h => h.text)) === JSON.stringify(HOSTS),
        `${at} the hosts shown were ${JSON.stringify(m.hosts.map(h => h.text))}`,
    );
    for (const h of m.hosts) {
        /* SETTINGS-53 */
        expect(
            game,
            h.tag === 'BDI' && h.dir === 'ltr',
            `${at} ${h.text} isn't in its own ltr run`,
        );
        /* SETTINGS-53 */
        expect(
            game,
            h.inside && !h.ellipsis && !h.hidden,
            `${at} ${h.text.slice(0, 30)}… is cut short (inside ${h.inside}, ellipsis ${h.ellipsis}, hidden ${h.hidden})`,
        );
    }
    /* SETTINGS-53: the 100-character host wraps at phone width rather than running off */
    expect(game, (m.hosts[1]?.lines ?? 0) > 1, `${at} the long host doesn't wrap`);
    const credited = m.links.filter(l => l.href?.startsWith('https://'));
    /* SETTINGS-53 */
    expect(
        game,
        credited.length === 3 && credited.every(l => l.rel === 'noreferrer noopener'),
        `${at} links were ${JSON.stringify(credited.map(l => [l.text, l.rel]))}`,
    );
    /* SETTINGS-53 */
    expect(
        game,
        m.links.some(l => l.text === 'Third-party notices' && l.href === notices),
        `${at} no notices link`,
    );
    for (const l of m.links)
        /* THEME-05 */
        expect(
            game,
            l.height >= TOUCH_PX && l.edges,
            `${at} "${l.text}" takes taps on ${l.height}px (row edges ${l.edges ? '' : 'not '}on it)`,
        );
    /* SETTINGS-53: linked and unlinked credits sit at one pitch (the long host aside) */
    const pitch = m.rows.filter(r => !r.long).map(r => r.height);
    expect(
        game,
        pitch.length === 3 &&
            Math.max(...pitch) - Math.min(...pitch) <= PITCH_SLACK_PX &&
            m.rows.some(r => !r.linked && !r.long),
        `${at} credit rows are ${pitch.map(h => h.toFixed(1)).join(', ')}px tall`,
    );
    /* SETTINGS-53: the host and what a credit is for read as different things */
    expect(
        game,
        m.hostColour !== m.forColour,
        `${at} the host and the "for" line share a colour (${m.hostColour})`,
    );
}

/** About's own credit rows (the fonts, the app's packages), each a fingertip tall. */
function measureAppCredits(about) {
    return [...about.querySelectorAll('.about-credits > ul > li')].map(li => ({
        text: li.textContent,
        height: li.getBoundingClientRect().height,
    }));
}

/** Whether a tap on the words of each of About's own links, on every line they take, lands on that
 * link: two in one sentence lay under each other's touch areas (THEME-05, 2026-12-27). */
function measureOwnLinks(about) {
    const links = about.querySelectorAll('.about-text > p a, .about-credits > ul > li a');
    return [...links].map(a => {
        a.scrollIntoView({ block: 'center' });
        const lines = [...a.getClientRects()];
        return {
            text: a.textContent,
            tapped: lines.every(r => {
                const x = r.left + r.width / 2;
                const hit = document.elementFromPoint(x, r.top + r.height / 2);
                return hit !== null && a.contains(hit);
            }),
        };
    });
}

/** About's own rows and links: each row a fingertip tall, each link where its words are. */
async function checkOwnLinks(page, { game, expect }) {
    for (const row of await page.locator('.about-section').evaluate(measureAppCredits))
        /* SETTINGS-53, THEME-05 */
        expect(
            game,
            row.height >= TOUCH_PX && row.height <= ABOUT_ROW_MAX_PX,
            `credits in About: "${row.text}" is a ${row.height}px row`,
        );
    const own = await page.locator('.about-section').evaluate(measureOwnLinks);
    const missed = own.filter(l => !l.tapped).map(l => l.text);
    /* SETTINGS-20, THEME-05: the source, GameSlate's licence, the plugins' permission, the fonts
     * and the packages */
    expect(
        game,
        own.length === 5 && missed.length === 0,
        `About's own links: a tap misses ${JSON.stringify(missed)} of ${own.length}`,
    );
}

/* About's rows sit at an even pitch of about a fingertip */
const ABOUT_ROW_MAX_PX = 48;

export async function checkCredits(browser, { game, port, expect, outDir }) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    try {
        const pluginName = await withCredits(ctx);
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/`);
        await page.waitForSelector('[data-panel-tab]');
        await openSettingsPage(page, 'plugins');
        /* the page asks for /api/plugins as Settings renders: read the name once the route has
         * answered, not at the click, which raced it (2026-12-15) */
        const name = await waitForName(pluginName);
        if (!name) return expect(game, false, 'credits: the demo lists no plugin');
        /* the plugin's own page, from its row in the list (SETTINGS-310, 313) */
        const card = await openPluginPage(page, name);
        await page.waitForTimeout(500);
        /* the credits are a row of the plugin's page that opens a page of their own (SETTINGS-315) */
        const dropdown = card.locator('a.plugin-row', {
            has: page.locator('.settings-row-title', { hasText: /^Credits$/ }),
        });
        /* SETTINGS-53 */
        expect(
            game,
            (await dropdown.count()) === 1,
            "credits: the plugin's page has no Credits row",
        );
        if ((await dropdown.count()) !== 1) return;
        const tall = (await dropdown.boundingBox())?.height ?? 0;
        /* THEME-05 */
        expect(game, tall >= TOUCH_PX, `credits: the Credits row is ${tall}px tall`);
        expect(
            game,
            (await page.locator('.plugin-credits-list').count()) === 0,
            "credits: the list is already on the plugin's page, not a page of its own",
        );
        await dropdown.click();
        const list = page.locator('.plugin-page .plugin-credits-list');
        await list.waitFor({ timeout: 5000 });
        const id = await page.evaluate(
            n =>
                fetch('/api/plugins')
                    .then(r => r.json())
                    .then(b => b.plugins.find(p => p.name === n)?.id),
            name,
        );
        const notices = `/api/plugin-notices/${encodeURIComponent(id)}`;
        const where = { game, expect, notices };
        checkList(await list.evaluate(measureCredits), {
            ...where,
            where: 'Settings → Plugins',
        });
        await page
            .locator('.plugin-page')
            .screenshot({ path: path.join(outDir, `demo-${game}-credits-settings.png`) });

        await openSettingsPage(page, 'about');
        /* SETTINGS-824: About lists the plugin as a row that opens its page, and holds none of its credits */
        const about = page.locator('.about-plugins li', {
            has: page.locator('a', { hasText: name }),
        });
        expect(game, (await about.count()) === 1, `credits: About lists no row for ${name}`);
        if ((await about.count()) !== 1) return;
        /* the link is measured: the item around it can be tall while the row inside has collapsed */
        const link = about.locator('a.settings-row');
        const problem = pluginRowProblem(name, {
            link: (await link.count()) === 1 ? ((await link.boundingBox())?.height ?? 0) : null,
            item: (await about.boundingBox())?.height ?? 0,
        });
        expect(game, problem === null, problem ?? '');
        expect(
            game,
            (await page.locator('.about-section .plugin-credits-list').count()) === 0,
            "credits: About still lists a plugin's credits",
        );
        await checkOwnLinks(page, { game, expect });
        await about.evaluate(el => el.scrollIntoView({ block: 'end' }));
        await page.screenshot({ path: path.join(outDir, `demo-${game}-credits-about.png`) });
        await about.locator('a').click();
        await page.locator('.plugin-page').waitFor({ timeout: 5000 });
    } finally {
        await closeRouted(ctx);
    }
}
