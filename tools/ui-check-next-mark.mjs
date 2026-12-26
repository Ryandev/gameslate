#!/usr/bin/env node
/*
 * Offline check of the pin NEXT names (docs/specs/map.md, MAP-388, MAP-389, MAP-394), at a phone
 * (390 px) and iPad landscape (1180 x 820), in the real built CSS. The real MapPinButton is drawn
 * three ways on one map (a tapped pin's white ring, a boss's red ring, the Next pin) and once
 * with all three on one pin, beside area names put where the Next label would go; the real label
 * pass (`arrangeMapLabels`) runs in the page. It asserts with getBoundingClientRect and computed
 * styles that:
 *  - the Next ring is the accent's, neither the tapped pin's white nor the boss's red, and lies
 *    outside both on the pin that wears all three;
 *  - the "Next: <name>" label is shown, inside the map, and covers no area name that is drawn, no
 *    pin and no other label.
 * No screenshot is taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-next-mark.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
/* a sub-pixel is not an overlap */
const SLACK = 0.5;
/* the open pin's ring reaches this far past its token: a 7 px shadow (MAP-372) */
const OPEN_REACH_PX = 7;

/* the page: real pins, drawn and arranged in a browser */
const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MapPinButton } from './packages/web/src/map/MapPins.tsx';
import { arrangeMapLabels } from './packages/web/src/map/map-labels.ts';

const noop = () => undefined;
const done = { done: false, auto: false, manual: false };
const glyph = (role) => ({ glyph: role === 'boss' ? 'enemy' : 'key', role });
function Pin({ id, label, left, top, boss, open, next }) {
    return (
        <MapPinButton
            lm={{ id, label, world: [0, 0, 0] }}
            label={label}
            kind={boss ? 'enemy' : 'item'}
            left={left}
            top={top}
            tokenUrl={null}
            isSpotlighted={false}
            isOpen={open}
            next={next}
            done={done}
            doneWord="Opened"
            onOpen={noop}
            glyph={glyph(boss ? 'boss' : 'item')}
        />
    );
}
const Name = ({ text, left, top }) => (
    <div className="map-place-name" style={{ left, top }}>
        <span className="map-place-name-text">{text}</span>
    </div>
);
window.mountMap = () => {
    flushSync(() =>
        createRoot(document.body).render(
            <div className="fm-map-panel" style={{ height: 600 }}>
                <div className="map-stage" style={{ height: 600 }}>
                    <div id="viewport" className="map-viewport" style={{ position: 'relative', width: '100%', height: '100%' }}>
                        <Name text="Reverse Outer Wall" left="62%" top="30%" />
                        <Name text="Marble Gallery" left="44%" top="30%" />
                        <Name text="Long Library" left="20%" top="70%" />
                        <Pin id="open" label="Save Room" left="12%" top="15%" open />
                        <Pin id="boss" label="Slogra" left="30%" top="15%" boss />
                        <Pin id="next" label="Creature" left="50%" top="30%" next="named" />
                        <Pin id="all3" label="Dracula" left="75%" top="15%" boss open next="named" />
                        <Pin id="plain" label="Chest" left="52%" top="36%" />
                    </div>
                </div>
            </div>,
        ),
    );
    arrangeMapLabels(document.getElementById('viewport'));
};
/* MAP-426: one goal with a long name beside a wall of pins, with the mark off and on: the whole
 * "Next: <name>" has no room, and the goal must still say its name */
window.mountCrowded = wallAt => {
    document.getElementById('crowded')?.remove();
    const scene = (id, next) => (
        <div id={id} className="map-viewport" style={{ position: 'relative', width: 320, height: 120, margin: 12 }}>
            <Name text="Throne Hall" left="250px" top="20px" />
            <Pin id={id + '-goal'} label="The Keep's throne room" left="30px" top="70px" next={next} />
            <Pin id={id + '-wall'} label="Wall" left={wallAt + 'px'} top="70px" />
        </div>
    );
    const host = document.createElement('div');
    host.id = 'crowded';
    host.style.cssText = 'display:block';
    document.body.append(host);
    flushSync(() =>
        createRoot(host).render(
            <div>
                <div>{scene('crowded-off', undefined)}</div>
                <div>{scene('crowded-on', 'named')}</div>
            </div>,
        ),
    );
    for (const id of ['crowded-off', 'crowded-on']) arrangeMapLabels(document.getElementById(id));
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'next-mark.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/* runs in the page */
function measure() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
        };
    };
    const pin = id =>
        [...document.querySelectorAll('button.map-landmark')].find(
            b =>
                b.title.endsWith(id) ||
                b.title.includes(`: ${id}`) ||
                b.title.startsWith(`${id} (`),
        );
    const ringOf = el => {
        const after = window.getComputedStyle(el, '::after');
        const token = el.querySelector('.landmark-token');
        /* the ring's own width, its border included: a computed `width` leaves the border out
         * under content-box and has it in under border-box */
        const border =
            after.boxSizing === 'border-box'
                ? 0
                : Number.parseFloat(after.borderLeftWidth) +
                  Number.parseFloat(after.borderRightWidth);
        return {
            color: after.borderTopColor,
            width: Number.parseFloat(after.width) + border,
            at: box(el),
            tokenWidth: token ? token.getBoundingClientRect().width : 0,
        };
    };
    const tokenStyle = el => {
        const s = window.getComputedStyle(el.querySelector('.landmark-token'));
        return { outline: s.outlineColor, outlineStyle: s.outlineStyle, border: s.borderTopColor };
    };
    const all = Object.fromEntries(
        ['Save Room', 'Slogra', 'Creature', 'Dracula', 'Chest'].map(n => [n, pin(n)]),
    );
    const tag = el => {
        const t = el.querySelector('.landmark-tag');
        const s = window.getComputedStyle(t);
        return { ...box(t), display: s.display, visibility: s.visibility, text: t.textContent };
    };
    return {
        viewport: box(document.getElementById('viewport')),
        nextRing: ringOf(all.Creature),
        allRing: ringOf(all.Dracula),
        openToken: tokenStyle(all['Save Room']),
        bossToken: tokenStyle(all.Slogra),
        plainHasRing: window.getComputedStyle(all.Chest, '::after').content,
        nextTag: tag(all.Creature),
        allTag: tag(all.Dracula),
        bossFirstChild: all.Dracula.querySelector('.landmark-token')?.className,
        names: [...document.querySelectorAll('.map-place-name')].map(n => ({
            text: n.textContent,
            shown: n.dataset.spot !== 'hidden',
            ...box(n.firstElementChild),
        })),
        markers: [...document.querySelectorAll('button.map-landmark')].map(b => ({
            id: b.title,
            ...box(b.firstElementChild),
        })),
        otherTags: [...document.querySelectorAll('button.map-landmark:not(.is-next-pin)')]
            .filter(b => b.dataset.labelSide !== 'hidden')
            .map(b => ({ id: b.title, ...box(b.querySelector('.landmark-tag')) })),
    };
}

/* runs in the page: the words each pin and name shows now, and the Next label's box */
function measureCrowded() {
    const read = id => {
        const view = document.getElementById(id);
        const r = view.getBoundingClientRect();
        const goal =
            view.querySelector('button[title$="throne room"]') ??
            view.querySelector('button.map-landmark');
        const tag = goal.querySelector('.landmark-tag');
        const t = tag.getBoundingClientRect();
        return {
            viewport: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
            words: [...view.querySelectorAll('.landmark-tag, .map-place-name-text')]
                .map(el => el.innerText.trim())
                .filter(w => w !== ''),
            goalWords: tag.innerText.trim(),
            form: goal.dataset.nextForm,
            side: goal.dataset.labelSide,
            tag: { left: t.left, top: t.top, right: t.right, bottom: t.bottom },
            markers: [...view.querySelectorAll('button.map-landmark')]
                .filter(b => b !== goal)
                .map(b => {
                    const m = b.firstElementChild.getBoundingClientRect();
                    return { left: m.left, top: m.top, right: m.right, bottom: m.bottom };
                }),
        };
    };
    return { off: read('crowded-off'), on: read('crowded-on') };
}

const overlaps = (a, b) =>
    a.left < b.right - SLACK &&
    b.left < a.right - SLACK &&
    a.top < b.bottom - SLACK &&
    b.top < a.bottom - SLACK;
const inside = (r, outer) =>
    r.left >= outer.left - SLACK &&
    r.right <= outer.right + SLACK &&
    r.top >= outer.top - SLACK &&
    r.bottom <= outer.bottom + SLACK;

function judge(label, m, fail) {
    const rgb = c => c.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
    const [r, g, b] = rgb(m.nextRing.color);
    fail(!(r > 240 && g > 240 && b > 240), `${label}: the Next ring is white, the tapped pin's`);
    fail(!(r > 150 && g < 90 && b < 90), `${label}: the Next ring is red, a boss's`);
    fail(
        m.plainHasRing === 'none' || m.plainHasRing === 'normal',
        `${label}: a plain pin wears a ring`,
    );
    fail(
        m.nextRing.width > m.nextRing.tokenWidth,
        `${label}: the Next ring is no wider than the pin`,
    );
    /* on the pin with all three, the Next ring lies outside the open ring's reach */
    const reach = (m.allRing.width - m.allRing.tokenWidth) / 2;
    fail(
        reach >= OPEN_REACH_PX + 2,
        `${label}: the Next ring reaches ${reach.toFixed(1)} px past the pin, not outside the tapped pin's ring (${OPEN_REACH_PX} px)`,
    );
    fail(
        reach <= 14,
        `${label}: the Next ring reaches ${reach.toFixed(1)} px: a wide glow over its neighbours`,
    );
    fail(m.openToken.outlineStyle === 'solid', `${label}: the tapped pin lost its white ring`);
    for (const [what, t] of [
        ['Next label', m.nextTag],
        ['all-three label', m.allTag],
    ]) {
        fail(
            t.display !== 'none' && t.visibility === 'visible',
            `${label}: the ${what} is not shown`,
        );
        fail(inside(t, m.viewport), `${label}: the ${what} leaves the Map`);
        for (const n of m.names)
            if (n.shown)
                fail(!overlaps(t, n), `${label}: the ${what} lies over the area name "${n.text}"`);
        for (const o of m.otherTags)
            fail(!overlaps(t, o), `${label}: the ${what} lies over the label of ${o.id}`);
        for (const k of m.markers)
            fail(!overlaps(t, k), `${label}: the ${what} lies over the pin ${k.id}`);
    }
    /* the ring is at least a full pin's (MAP-398) and the label hangs off it, never across it (MAP-395) */
    fail(
        m.nextRing.width >= 42 - SLACK,
        `${label}: the Next ring is ${m.nextRing.width} px: under 42`,
    );
    const half = m.nextRing.width / 2;
    const cx = (m.nextRing.at.left + m.nextRing.at.right) / 2;
    const cy = (m.nextRing.at.top + m.nextRing.at.bottom) / 2;
    fail(
        !overlaps(m.nextTag, {
            left: cx - half,
            right: cx + half,
            top: cy - half,
            bottom: cy + half,
        }),
        `${label}: the Next label cuts through its ring`,
    );
    fail(m.nextTag.text === 'Next: Creature', `${label}: the label reads "${m.nextTag.text}"`);
    /* an area name that is drawn is not taken off by the Next label's coming */
    fail(m.names.filter(n => n.shown).length >= 1, `${label}: every area name is hidden`);
}

/* MAP-426: where the goal's own name shows with the switch off, it shows with it on, in the form
 * the scene is built for: the name alone (a wall that leaves room for it but not "Next: ") or on
 * two lines (a wall that leaves room for the halves only). A neighbour's name may give way. */
function judgeCrowded(label, c, form, fail) {
    const name = "The Keep's throne room";
    const said = w => w.replace(/\s+/g, ' ').trim();
    const at = `${label}, ${form}`;
    fail(said(c.off.goalWords) === name, `${at}: the switch-off goal says "${c.off.goalWords}"`);
    /* the scene is the case it is for: the whole words have no room, this form has */
    fail(c.on.form === form, `${at}: the crowded goal took the form "${c.on.form}", not ${form}`);
    fail(c.on.goalWords !== '', `${at}: the goal has a ring and no word`);
    fail(
        said(c.on.goalWords) === name,
        `${at}: with the mark on the goal says "${said(c.on.goalWords)}", not its own name`,
    );
    fail(inside(c.on.tag, c.on.viewport), `${at}: the goal's words leave the Map`);
    for (const k of c.on.markers)
        fail(!overlaps(c.on.tag, k), `${at}: the goal's words lie over a pin`);
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
            );
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mountMap());
            await page.waitForTimeout(100);
            await page.evaluate(() => window.mountMap());
            const m = await page.evaluate(measure);
            measured++;
            judge(win.name, m, (ok, msg) => ok || failures.push(msg));
            /* the wall stands where the switch-off name ends, and this much further: the mark's ring
             * costs the label 10 px, "Next: " about 40, so 25 leaves room for the name alone only,
             * and 3 for neither, the two lines being the form left */
            await page.evaluate(() => window.mountCrowded(2000));
            const off = (await page.evaluate(measureCrowded)).off;
            const wallFor = gap => off.tag.right - off.viewport.left + 11 + gap;
            for (const [gap, form] of [
                [25, 'name'],
                [3, 'lines'],
            ]) {
                await page.evaluate(at => window.mountCrowded(at), wallFor(gap));
                measured++;
                judgeCrowded(
                    win.name,
                    await page.evaluate(measureCrowded),
                    form,
                    (ok, msg) => ok || failures.push(msg),
                );
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-next-mark: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-next-mark: ${measured} layouts measured, the Next ring told apart, its label clear of the area names`,
    );
}

await main();
