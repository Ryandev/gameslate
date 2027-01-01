/* The Pages site in a browser (docs/specs/site.md), part of the demo page check: at a computer's, a
 * tablet's and a phone's size, what a page shows, how its controls move it, and the demo played in
 * place. Requests and console errors are gathered by the check's own `openAt`. */
import { contrast } from './css-colour.mjs';
import { TABS } from './site/page.mjs';
import { checkGet } from './ui-check-site-get.mjs';
import { checkOpening } from './ui-check-site-opening.mjs';
import { PHONE_PX, checkPhone } from './ui-check-site-phone.mjs';
import { closeWindow, openWindow } from './ui-check-site-window.mjs';
import { checkSystems } from './ui-check-site-systems.mjs';

/* WCAG's minimum for body text */
const BODY_CONTRAST = 4.5;
const TOUCH_PX = 44;
const READING_PX = 20;
/* a section is this wide and tall before it fills the screen, and the demo plays in place */
const WIDE_PX = 1100;
const TABLET_PX = 761;
const MOVE_MS = 5000;

/* every page: nothing off the side, big enough to touch, its text readable, the font loaded */
const lookOf = page =>
    page.evaluate(async touchPx => {
        await document.fonts.ready;
        for (const img of document.querySelectorAll('img')) {
            img.loading = 'eager';
            await img.decode().catch(() => undefined);
        }
        const shown = el => el.getClientRects().length > 0;
        const inText = el => el.closest('p, li, td, dd') && !el.matches('.btn, .sys a, .more a');
        const style = el => window.getComputedStyle(el);
        const ground = el => {
            for (let e = el; e; e = e.parentElement)
                if (style(e).backgroundColor !== 'rgba(0, 0, 0, 0)')
                    return style(e).backgroundColor;
            return 'rgb(255, 255, 255)';
        };
        return {
            wide: document.scrollingElement.scrollWidth - document.documentElement.clientWidth,
            small: [...document.querySelectorAll('a, button, summary')]
                .filter(el => shown(el) && !inText(el) && !el.matches('.skip'))
                .map(el => [el.textContent.trim().slice(0, 30), el.getBoundingClientRect().height])
                .filter(([, h]) => h < touchPx - 0.5),
            broken: [...document.querySelectorAll('img')]
                .filter(i => !(i.complete && i.naturalWidth > 0))
                .map(i => i.getAttribute('src')),
            text: [...document.querySelectorAll('p, li, td, th, dd, small, summary, .soft')]
                .filter(el => shown(el) && el.textContent.trim() !== '' && !el.closest('.scr, .ov'))
                .map(el => [style(el).color, ground(el)].join(' on '))
                .filter((c, i, all) => all.indexOf(c) === i),
            fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
            reading: [...document.querySelectorAll('.text > p, .text > ol > li')].map(
                el => style(el).fontSize,
            ),
            stored: window.localStorage.length + window.sessionStorage.length,
        };
    }, TOUCH_PX);

/** Any page of the site at any width (SITE-04, 05, 06, 18). */
export async function checkPage(page, width, name, expect) {
    const seen = await lookOf(page);
    const at = `at ${width}px ${name}`;
    expect(seen.wide <= 0, `SITE-18: ${at} runs ${seen.wide}px off the side`);
    expect(
        seen.small.length === 0,
        `SITE-06: ${at} has under ${TOUCH_PX}px: ${JSON.stringify(seen.small)}`,
    );
    expect(seen.broken.length === 0, `SITE-05: ${at} has pictures that don't load: ${seen.broken}`);
    for (const pair of seen.text) {
        const [ink, ground] = pair.split(' on ');
        expect(
            contrast(ink, ground) >= BODY_CONTRAST,
            `SITE-06: ${at} has text ${pair}, under ${BODY_CONTRAST}:1`,
        );
    }
    expect(
        seen.fonts.some(f => /Jost/.test(f)),
        `SITE-06: ${at} did not load its font (${seen.fonts})`,
    );
    /* the pages to read are set larger than the front page's lists, as the approved one is */
    const small = seen.reading.find(size => parseFloat(size) < READING_PX);
    expect(small === undefined, `SITE-06: ${at} sets its text in ${small}, under ${READING_PX}px`);
    expect(seen.stored === 0, `SITE-04: ${at} stored something (${seen.stored})`);
}

/* waits for `question` (a function run in the page) to be true; false after MOVE_MS */
const comes = (page, question, arg) =>
    page
        .waitForFunction(question, arg, { timeout: MOVE_MS })
        .then(() => true)
        /* Recovered: it did not come in time, and the check that asked says what was missing */
        .catch(() => false);

/** The front page and what its scripts add. */
export async function checkSite(page, width, expect) {
    const wide = width >= WIDE_PX;
    /* before anything below scrolls to it, for then it counts up */
    if (wide) {
        const said = await countSaid(page);
        expect(
            said.shown === said.true,
            `SITE-22: unseen, the number of games reads ${said.shown}`,
        );
    }
    /* before the pictures are all asked for below */
    if (width <= PHONE_PX) await checkPhone(page, `at ${width}px`, expect);
    await checkOpening(page, width, { wide, tablet: width >= TABLET_PX }, expect);
    await checkPage(page, width, 'the front page', expect);
    await checkTabs(page, width, expect);
    await checkHelp(page, width, expect);
    await checkSystems(page, `at ${width}px`, expect);
    await checkGame(page, width, expect);
    await checkGet(page, `at ${width}px`, expect);
    if (wide) await checkSections(page, expect);
}

async function checkTabs(page, width, expect) {
    /* one frame for every tab, and nothing in it cut off */
    const frames = await page.evaluate(() =>
        [...document.querySelectorAll('.track .scr')].map(f => {
            const box = f.getBoundingClientRect();
            const words = f.querySelector('.ref');
            const about = f.parentElement.querySelector('.about')?.getBoundingClientRect();
            const last = words?.lastElementChild.getBoundingClientRect();
            const track = document.querySelector('.track').getBoundingClientRect();
            const cut =
                words !== null &&
                (words.scrollHeight > f.clientHeight ||
                    about.top < last.bottom ||
                    about.bottom > track.bottom);
            return `${Math.round(box.width)}x${Math.round(box.height)}${cut ? ' cut off' : ''}`;
        }),
    );
    expect(
        frames.length === TABS.length && new Set(frames).size === 1 && !frames[0].includes('cut'),
        `SITE-07: at ${width}px the tabs' frames are ${frames.join(', ')}`,
    );
    const at = () =>
        page.evaluate(() => {
            const track = document.querySelector('.track');
            const current = [...document.querySelectorAll('.tabbar [aria-current]')];
            return [
                Math.round(track.scrollLeft / track.clientWidth),
                ...current.map(a => a.textContent),
            ];
        });
    for (const [n, tab] of TABS.entries()) {
        /* a phone has the bar alone (SITE-44) */
        const press =
            n % 2 && width > PHONE_PX
                ? page.locator('.dots button').nth(n)
                : page.locator('.tabbar a').nth(n);
        await press.click();
        const moved = await comes(
            page,
            ([i, label]) =>
                document.querySelector('.tabbar [aria-current]')?.textContent === label &&
                Math.abs(
                    document
                        .querySelector(`.track article:nth-child(${i + 1})`)
                        .getBoundingClientRect().left,
                ) < 2,
            [n, tab.label],
        );
        expect(moved, `SITE-07: at ${width}px a press on ${tab.label} shows ${await at()}`);
    }
}

async function checkHelp(page, width, expect) {
    const heights = [];
    for (const id of ['know', 'works', 'fix']) {
        await page.locator(`.htabs [aria-controls="${id}"]`).click();
        const seen = await page.evaluate(() => ({
            shown: [...document.querySelectorAll('.panels > div')]
                .filter(d => window.getComputedStyle(d).visibility === 'visible')
                .map(d => d.id),
            height: document.querySelector('.panels').getBoundingClientRect().height,
            /* the pointer is still on the tab it pressed: white words on the page's ink all the same */
            chosenOn: window.getComputedStyle(
                document.querySelector('.htabs [aria-selected="true"]'),
            ).backgroundColor,
            ink: window.getComputedStyle(document.querySelector('.htabs [aria-selected="false"]'))
                .color,
        }));
        heights.push(seen.height);
        expect(
            seen.chosenOn === seen.ink,
            `SITE-29: at ${width}px the chosen tab, pointed at, is white on ${seen.chosenOn}`,
        );
        expect(seen.shown.join() === id, `SITE-29: at ${width}px ${id} shows ${seen.shown}`);
    }
    /* on a phone each is as tall as itself (SITE-41) */
    if (width > PHONE_PX)
        expect(
            new Set(heights).size === 1,
            `SITE-29: at ${width}px the tabs are ${heights}px tall`,
        );
    await page.keyboard.press('ArrowRight');
    const chosen = await page
        .locator('.htabs [aria-selected="true"]')
        .getAttribute('aria-controls');
    expect(chosen === 'know', `SITE-29: the right arrow chose ${chosen}`);
}

/* Doom: the one game with pictures in the repository */
async function checkGame(page, width, expect) {
    const dialog = page.locator('dialog[open]');
    const opened = await openWindow(page);
    expect(opened, `SITE-24: at ${width}px a press on Doom opened no window`);
    if (!opened) return;
    const seen = await page.evaluate(async () => {
        const d = document.querySelector('dialog');
        for (const i of d.querySelectorAll('img')) {
            i.loading = 'eager';
            await i.decode().catch(() => undefined);
        }
        const box = d.getBoundingClientRect();
        return {
            title: d.querySelector('h1').textContent,
            inside: box.left >= 0 && box.right <= document.documentElement.clientWidth,
            wide: d.scrollWidth - d.clientWidth,
            closed: [...d.querySelectorAll('.grp:not([open])')].length,
            groups: d.querySelectorAll('.grp').length,
            broken: [...d.querySelectorAll('img')].filter(i => i.naturalWidth === 0).length,
            pages: d.querySelectorAll('.pg').length,
            dots: d.querySelectorAll('.gd button').length,
        };
    });
    expect(
        seen.title === 'Doom' &&
            seen.inside &&
            seen.wide <= 0 &&
            seen.closed === 0 &&
            seen.groups > 3,
        `SITE-24: at ${width}px Doom's window is ${JSON.stringify(seen)}`,
    );
    expect(
        seen.broken === 0 && seen.pages > 1 && seen.dots === seen.pages,
        `SITE-26: at ${width}px Doom's pictures are ${JSON.stringify(seen)}`,
    );
    /* the picture picked brings its features to the front, and nothing turns by itself after */
    await dialog.locator('.gd button').nth(2).click();
    const front = await comes(page, () => {
        const on = [...document.querySelectorAll('dialog .grp.on')];
        const tops = [...document.querySelectorAll('dialog .grp')].map(
            g => g.getBoundingClientRect().top,
        );
        return (
            on.length === 1 &&
            on[0].dataset.name === document.querySelector('dialog .gc').textContent &&
            Math.min(...tops) === on[0].getBoundingClientRect().top
        );
    });
    expect(front, `SITE-26: at ${width}px the picture's group is not first`);
    await dialog.locator('.ver > summary').click();
    expect(
        await dialog.locator('.vm tbody tr').first().isVisible(),
        'SITE-24: "Verified" opens no table',
    );
    const closed = await closeWindow(page, () => page.keyboard.press('Escape'));
    const back = await comes(page, () => document.activeElement?.dataset.game === 'doom');
    expect(closed && back, `SITE-24: at ${width}px Escape does not go back to the game's name`);
}

/* the number of games as it stands, and as the heading's label has it */
const countSaid = page =>
    page.evaluate(() => ({
        shown: document.querySelector('#count').textContent,
        true: parseInt(
            document.querySelector('#games-t').getAttribute('aria-label'),
            10,
        ).toString(),
    }));

/* a section a screen, by the arrow and by one turn of the wheel */
async function checkSections(page, expect) {
    const top = () => page.evaluate(() => Math.round(window.scrollY / window.innerHeight));
    const reach = n => comes(page, i => Math.abs(window.scrollY - i * window.innerHeight) < 2, n);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const fits = await page.evaluate(() =>
        [...document.querySelectorAll('.screen')]
            .filter(
                s =>
                    Math.abs(s.offsetHeight - window.innerHeight) > 1 ||
                    s.scrollHeight > s.clientHeight + 1,
            )
            .map(s => s.id || s.className),
    );
    expect(fits.length === 0, `SITE-22: these sections don't fit the screen: ${fits}`);
    expect(
        await comes(page, () => document.querySelector('.ud.up').hidden),
        'SITE-22: an arrow up at the top',
    );
    await page.locator('.ud.dn').click();
    expect(await reach(1), `SITE-22: the arrow down went to section ${await top()}`);
    /* past the pause that keeps one turn from moving two */
    await page.waitForTimeout(1200);
    await page.mouse.move(20, 400);
    await page.mouse.wheel(0, 120);
    expect(await reach(2), `SITE-22: a turn of the wheel went to section ${await top()}`);
    await page.evaluate(() =>
        window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
    );
    expect(
        await comes(page, () => document.querySelector('.ud.dn').hidden),
        'SITE-22: an arrow down at the end',
    );
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

/** With no script: every word is there, no dead control shows, a game's name opens its page. */
export async function checkNoScript(page, expect) {
    const seen = {
        buttons: await page.locator('button:visible').count(),
        panels: await page.locator('.panels > div:visible').count(),
        demo: await page.getByTestId('try-demo').isVisible(),
    };
    expect(
        seen.buttons === 0 && seen.panels === 3 && seen.demo,
        `SITE-22: with scripts off the page shows ${JSON.stringify(seen)}`,
    );
    const said = await countSaid(page);
    expect(said.shown === said.true, `SITE-22: with scripts off it reads ${said.shown} games`);
    await page.locator('.sys a[data-game="doom"]').click();
    await page.waitForURL(/games\/doom\/$/, { timeout: MOVE_MS });
    expect(
        (await page.locator('article.game h1').textContent()) === 'Doom',
        'SITE-22: with scripts off a game has no page',
    );
}

/* both screens clear of their loading words; false once one says it failed, or after `mapMs` */
const playing = (page, mapMs) =>
    page
        .waitForFunction(
            () =>
                document.querySelector('.ov.failed')
                    ? 'failed'
                    : document.querySelectorAll('.ov.done').length === 2 && 'ready',
            undefined,
            { timeout: mapMs },
        )
        .then(async h => (await h.jsonValue()) === 'ready')
        /* Recovered: the words over the two screens say how far it came */
        .catch(() => false);

/* the page as it was before "Try it" */
const demoGone = page =>
    comes(
        page,
        () => !document.querySelector('.stage iframe') && !document.querySelector('.zoom.on'),
    );

/* the key the game gets when `key` is pressed on it: the engine's frame hears what shell.js sends */
async function keyReachesEngine(page, key) {
    const engine = page.frames().find(f => /\/engine\//.test(f.url()));
    if (!engine) return 'no engine frame';
    await engine.evaluate(() => {
        document.addEventListener('keydown', e => (window.lastKeyHeard = e.code), { once: true });
        window.focus();
    });
    await page.keyboard.press(key, { delay: 200 });
    return engine.evaluate(() => window.lastKeyHeard ?? 'nothing');
}

/** The demo in the page (SITE-25). `live` is whether this build holds the engine and the reader;
 * `mapMs` how long the map may take. */
export async function checkPlay(page, { live, mapMs }, expect) {
    const early = await page.evaluate(() =>
        window.performance
            .getEntriesByType('resource')
            .map(r => r.name)
            .filter(u => u.includes('/demo/')),
    );
    expect(early.length === 0, `SITE-25: asked for before the press: ${early[0]}`);
    const play = () => page.locator('[data-play]').click();
    await play();
    if (!live) return;
    let ready = await playing(page, mapMs);
    /* a busy machine spends the plugin's time budget on its own (sdk restart-budget.ts), and the page
     * then says to try again: what a visitor would do, and once must be enough */
    if (!ready && (await page.locator('.ov', { hasText: 'Exit, then try again' }).count()) > 0) {
        await page.locator('[data-exit]').click();
        await demoGone(page);
        await play();
        ready = await playing(page, mapMs);
    }
    const said = await page.locator('.ov p').allTextContents();
    expect(ready, `SITE-25: the game and the map did not both come: ${JSON.stringify(said)}`);
    if (!ready) return;
    const frame = page.frameLocator('.stage iframe');
    const near = (a, b) => ['x', 'y', 'width', 'height'].every(k => Math.abs(a[k] - b[k]) <= 3);
    const placed = async () => {
        const game = await frame.locator('.demo-stage').boundingBox();
        const tv = await page.locator('.tv .scrn').boundingBox();
        const app = await frame.locator('#app').boundingBox();
        const tablet = await page.locator('.tab').boundingBox();
        return near(game, tv) && app.x > tablet.x && app.x + app.width < tablet.x + tablet.width
            ? ''
            : JSON.stringify({ game, tv, app, tablet });
    };
    expect(
        (await placed()) === '',
        `SITE-25: the screens are not in their places: ${await placed()}`,
    );
    expect(
        await comes(page, () => document.querySelector('.tv.live')),
        'SITE-25: the game has no outline',
    );
    expect(
        (await page.locator('.kg').isVisible()) === true,
        "SITE-25: the game's keys are not shown",
    );
    expect(
        !(await page.locator('.abar').isVisible()),
        "SITE-25: the drawn tab bar is still behind the app's own",
    );
    expect(
        await comes(page, () => {
            const stage = document.querySelector('.stage iframe.here');
            return stage && window.getComputedStyle(stage).opacity === '1';
        }),
        'SITE-25: the frame is still hidden after its page said it is there',
    );
    const cog = frame.locator('.fm-topbar-cog');
    expect(
        (await cog.count()) > 0,
        'SITE-25: no cog in the app to look for: has its class changed?',
    );
    expect(!(await cog.first().isVisible()), 'SITE-25: the app in the page still shows its cog');
    expect(
        (await keyReachesEngine(page, 'Space')) === 'ControlLeft',
        'SITE-25: Space does not reach the game as its fire key',
    );
    await frame.locator('#app').click({ position: { x: 120, y: 200 } });
    expect(
        await comes(page, () => document.querySelector('.tab.live')),
        'SITE-25: the map in use has no outline',
    );
    expect(await page.locator('.km').isVisible(), "SITE-25: the map's controls are not shown");
    await page.locator('[data-exit]').click();
    const gone = await demoGone(page);
    expect(gone, 'SITE-25: "Exit the game" leaves the demo on the page');
}
