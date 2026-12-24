/* The Pages site's front page in a browser (docs/specs/site.md), part of the demo page check: the
 * demo button in the first screen, its pictures loading, its touch sizes, contrast and width, at
 * 1440 and 390 px. Requests and console errors are gathered by the check's own `openAt`. */
import { contrast } from './css-colour.mjs';
import { TABS } from './site/page.mjs';

/* WCAG's minimum for body text */
const BODY_CONTRAST = 4.5;
const TOUCH_PX = 44;
/* a picture of the app narrower than this is too small to read */
const PICTURE_MIN_PX = 240;
/* the app's tabs, in the tab bar's order (tests/site-tabs.test.ts): a section each on the page */
const TAB_NAMES = TABS.map(t => t.tab);

export async function checkSite(page, width, expect) {
    const demo = page.getByTestId('try-demo');
    const button = await demo.boundingBox();
    /* SITE-01 */
    expect(
        (await demo.textContent()) === 'Try the live demo' &&
            button !== null &&
            button.y + button.height <= page.viewportSize().height,
        `SITE-01: at ${width}px "Try the live demo" is not in the first screen (${JSON.stringify(button)})`,
    );
    const seen = await page.evaluate(
        async ([touchPx]) => {
            /* the lazy pictures load once they are near: bring each in */
            for (const img of document.querySelectorAll('img')) {
                img.scrollIntoView();
                await img.decode().catch(() => undefined);
            }
            window.scrollTo(0, 0);
            /* what is shown: a link the narrow bar hides has no box */
            const small = [...document.querySelectorAll('.bar a, .btn, footer a')]
                .filter(el => el.getClientRects().length > 0)
                .map(el => [el.textContent?.trim(), el.getBoundingClientRect().height])
                .filter(([, h]) => h < touchPx);
            const style = el => window.getComputedStyle(el);
            return {
                pictures: [...document.querySelectorAll('img')].map(i => ({
                    src: i.getAttribute('src'),
                    loaded: i.complete && i.naturalWidth > 0,
                    alt: i.getAttribute('alt'),
                })),
                small,
                ink: style(document.querySelector('.lede')).color,
                cardInk: style(document.querySelector('.card p')).color,
                card: style(document.querySelector('.card')).backgroundColor,
                page: style(document.body).backgroundColor,
                wide: document.scrollingElement.scrollWidth - window.innerWidth,
                fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
                stored: window.localStorage.length + window.sessionStorage.length,
                /* the hero's text starts where the sections' headings do, under the bar */
                heroLeft: document.querySelector('.hero > *').getBoundingClientRect().left,
                headLeft: document.querySelector('section.wrap h2').getBoundingClientRect().left,
                heroGap:
                    document.querySelector('.hero > *').getBoundingClientRect().top -
                    document.querySelector('.bar').getBoundingClientRect().bottom,
            };
        },
        [TOUCH_PX],
    );
    const shots = seen.pictures.filter(p => p.src?.startsWith('shots/'));
    /* SITE-05 */
    expect(
        shots.length > 0 && shots.every(p => p.loaded && (p.alt?.length ?? 0) > 0),
        `SITE-05: at ${width}px a picture of the app does not load (${JSON.stringify(shots)})`,
    );
    await checkTabs(page, width, expect);
    await checkAnswers(page, width, expect);
    /* SITE-06 */
    expect(
        seen.small.length === 0,
        `SITE-06: at ${width}px these are under ${TOUCH_PX}px tall: ${JSON.stringify(seen.small)}`,
    );
    /* SITE-06: the muted text on the page and on a card */
    for (const [ink, ground] of [
        [seen.ink, seen.page],
        [seen.cardInk, seen.card],
    ]) {
        expect(
            contrast(ink, ground) >= BODY_CONTRAST,
            `SITE-06: at ${width}px text ${ink} on ${ground} is under ${BODY_CONTRAST}:1`,
        );
    }
    /* SITE-06 */
    expect(seen.wide <= 0, `SITE-06: at ${width}px the page runs ${seen.wide}px off the side`);
    /* SITE-06: the app's own fonts, from the site */
    expect(
        ['Newsreader', 'Plus Jakarta Sans'].every(f =>
            seen.fonts.some(l => l.replace(/"/g, '') === f),
        ),
        `SITE-06: at ${width}px the app's fonts did not load (${seen.fonts})`,
    );
    /* SITE-06: the hero keeps the page's edge and its own room under the bar */
    expect(
        Math.abs(seen.heroLeft - seen.headLeft) <= 1 && seen.heroGap >= 20,
        `SITE-06: at ${width}px the hero starts at ${seen.heroLeft}px (headings ${seen.headLeft}px), ${seen.heroGap}px under the bar`,
    );
    /* SITE-04: nothing kept */
    expect(seen.stored === 0, `SITE-04: the front page stored something (${seen.stored})`);
    /* SITE-04 */
    expect((await page.locator('script').count()) === 0, 'SITE-04: the front page has a script');
}

/* SITE-07: a section per tab, in order down the page, each but Ref with a readable picture */
async function checkTabs(page, width, expect) {
    /* the pictures were brought in and decoded by checkSite's first look */
    const tabs = await page.evaluate(() =>
        [...document.querySelectorAll('section[data-tab]')].map(sec => ({
            tab: sec.getAttribute('data-tab'),
            top: sec.getBoundingClientRect().top,
            pictures: [...sec.querySelectorAll('img')].map(i => ({
                src: i.getAttribute('src'),
                loaded: i.complete && i.naturalWidth > 0,
                width: i.getBoundingClientRect().width,
            })),
        })),
    );
    expect(
        tabs.map(t => t.tab).join() === TAB_NAMES.join() &&
            tabs.every((t, i) => i === 0 || t.top > tabs[i - 1].top),
        `SITE-07: at ${width}px the tabs' sections are ${JSON.stringify(tabs.map(t => [t.tab, t.top]))}`,
    );
    const unreadable = tabs.filter(
        t =>
            (t.tab === 'Ref') !== (t.pictures.length === 0) ||
            t.pictures.some(p => !p.loaded || p.width < PICTURE_MIN_PX),
    );
    expect(
        unreadable.length === 0,
        `SITE-07: at ${width}px these tabs' pictures are missing, extra, not loaded or under ${PICTURE_MIN_PX}px wide: ${JSON.stringify(unreadable)}`,
    );
}

/* SITE-18: the support table fits the screen, and on a phone each game is a card of named cells */
async function checkAnswers(page, width, expect) {
    const table = await page.evaluate(() => {
        const t = document.querySelector('table.support');
        const rows = [...t.querySelectorAll('tbody tr')];
        const right = el => el.getBoundingClientRect().right;
        return {
            rows: rows.length,
            overflow: Math.max(...rows.map(right)) - window.innerWidth,
            head: window.getComputedStyle(t.querySelector('thead')).position,
            labelled: rows.every(r =>
                [...r.children].every(c => (c.getAttribute('data-label') ?? '') !== ''),
            ),
            stacked: window.getComputedStyle(rows[0]).display === 'block',
            top: t.getBoundingClientRect().top,
            firstTab: document.querySelector('section[data-tab]').getBoundingClientRect().top,
        };
    });
    expect(
        table.rows > 0 && table.overflow <= 0 && table.labelled && table.top < table.firstTab,
        `SITE-18: at ${width}px the support table is ${JSON.stringify(table)}`,
    );
    expect(
        width <= 640 === table.stacked,
        `SITE-18: at ${width}px the support table's rows ${table.stacked ? 'are' : 'are not'} stacked`,
    );
}

/* SITE-18: the Ship of Harkinian page has the front page's touch sizes and does not run off the side */
export async function checkSohPage(page, width, expect) {
    const seen = await page.evaluate(
        async ([touchPx]) => ({
            wide: document.scrollingElement.scrollWidth - window.innerWidth,
            small: [...document.querySelectorAll('.bar a, .btn, footer a')]
                .filter(el => el.getClientRects().length > 0)
                .map(el => [el.textContent?.trim(), el.getBoundingClientRect().height])
                .filter(([, h]) => h < touchPx),
            script: document.querySelectorAll('script').length,
            sections: [...document.querySelectorAll('main section')].map(s => s.id),
        }),
        [TOUCH_PX],
    );
    expect(
        seen.wide <= 0 && seen.small.length === 0 && seen.script === 0,
        `SITE-18: at ${width}px the Ship of Harkinian page is ${JSON.stringify(seen)}`,
    );
    expect(
        seen.sections.join() === 'version,shows,not-tracked,report',
        `SITE-16: its sections are ${seen.sections}`,
    );
}
