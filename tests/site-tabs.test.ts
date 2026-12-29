// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { TABS, renderSitePage } from '../tools/site/page.mjs';
import {
    DEVICES,
    SHOTS,
    shotButtons,
    shotFile,
    shotProblems,
    textInPicture,
    type SiteShot,
} from '../tools/site/shots.mjs';
import { readSupport } from '../tools/site/support.mjs';
import { MAP_MODES, type MapMode } from '../packages/web/src/map/map-mode.js';
import { CameraTools } from '../packages/web/src/map/MapChrome.js';
import { TAB_LABEL } from '../packages/web/src/panels/ShellChrome.js';
import type { Camera3DAngles } from '../packages/web/src/map/map-projection.js';
import { render } from '../packages/web/src/testing/render.js';

/* The front page's page per tab and the pictures of the app (docs/specs/site.md, #95, #428). */
const doc = new DOMParser().parseFromString(
    renderSitePage(readSupport(), { readsEmulators: true }),
    'text/html',
);
const shot = (id: string): SiteShot => {
    const s = SHOTS.find(x => x.id === id);
    if (!s) throw new Error(`no shot ${id}`);
    return s;
};
const words = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');

/* the Map's toolbar as the app has it, with its own state, as the demo's map would hold it */
function Toolbar() {
    const [angles, setAngles] = useState<Camera3DAngles>({ yawDeg: 0, pitchDeg: 90 });
    const [mode, setMode] = useState<MapMode>('render');
    const [follow, setFollow] = useState(false);
    return createElement(CameraTools, {
        hasMeshLayer: true,
        isTiltedOrRotated: angles.pitchDeg < 85,
        angles,
        setAngles,
        modes: MAP_MODES,
        mode,
        onChangeMode: setMode,
        follow,
        onToggleFollow: () => setFollow(f => !f),
        zoomPct: 100,
        offMiddle: false,
        onResetView: () => undefined,
    });
}

/* what site-shots reads of a toolbar button: its text and whether it is active */
function buttonSeen(container: HTMLElement, title: string) {
    const b = [...container.querySelectorAll('button')].find(x =>
        (x.getAttribute('title') ?? '').startsWith(title),
    );
    return b && { text: b.textContent ?? '', active: b.classList.contains('active') };
}

describe("the front page's tabs", () => {
    /* the site's names for two of the app's tabs (the maintainer, 2026-12-26) */
    const SITE_NAME: Record<string, string> = { Inventory: 'Items', Ref: 'Manual' };

    it('SITE-07: a page per tab of the app, in its order, then the guide and the plugins', () => {
        const labels = Object.values(TAB_LABEL).map(l => SITE_NAME[l] ?? l);
        expect(TABS.map(t => t.label)).toEqual([...labels, 'Your guide', 'Plugins']);
        const pages = [...doc.querySelectorAll('.track article')];
        expect(pages.map(p => p.getAttribute('data-tab'))).toEqual(TABS.map(t => t.label));
        for (const p of pages) {
            expect(words(p.querySelector('h2')).length).toBeGreaterThan(8);
            expect(words(p.querySelector('.soft')).length).toBeGreaterThan(50);
            expect(p.querySelector('.scr')).not.toBeNull();
        }
        /* the bar's links go to them, so it works with no script */
        expect([...doc.querySelectorAll('.tabbar a')].map(a => a.getAttribute('href'))).toEqual(
            pages.map(p => `#${p.id}`),
        );
    });

    it('SITE-05: every picture of the app on the page is one the build takes, with a text alternative', () => {
        const files = SHOTS.map(s => `shots/${shotFile(s)}`);
        const shown = [...doc.querySelectorAll('img[src^="shots/"]')];
        expect(shown.length).toBeGreaterThan(5);
        for (const i of shown) {
            expect(files).toContain(i.getAttribute('src'));
            expect(i.getAttribute('alt')?.length).toBeGreaterThan(10);
        }
        expect(new Set(SHOTS.map(s => s.device))).toEqual(new Set(Object.keys(DEVICES)));
        expect(doc.querySelector('#tab-map img')?.getAttribute('src')).toBe('shots/tilt.png');
    });

    it("SITE-08: each Map picture's buttons, pressed on one toolbar in SHOTS' order and pressed back after, read as the picture says", () => {
        const { container, click } = render(createElement(Toolbar));
        const find = (title: string) =>
            [...container.querySelectorAll('button')].find(x =>
                (x.getAttribute('title') ?? '').startsWith(title),
            );
        /* as site-shots does: the toolbar's state carries from one picture to the next */
        for (const s of SHOTS.filter(x => x.panel === 'map')) {
            const pressed = (s.toggles ?? []).map(t => find(t.title));
            for (const b of pressed) click(b);
            const seen = {
                buttons: shotButtons(s).map(t => buttonSeen(container, t.title)),
                panelText: '',
                packText: '',
            };
            expect(shotProblems(s, seen), s.id).toEqual([]);
            for (const b of pressed.reverse()) click(b);
        }
        expect([...container.querySelectorAll('button')].map(b => b.textContent)).toEqual(
            expect.arrayContaining(['Tilt', 'Render', 'Follow']),
        );
    });

    it('SITE-08: no picture of the whole level comes after one with Follow, which leaves the map zoomed in', () => {
        const follows = (s: SiteShot) => (s.toggles ?? []).some(t => t.title.startsWith('Follow'));
        /* each device's pictures are taken in a page of its own */
        const phone = SHOTS.filter(x => x.device === 'phone' && x.panel === 'map');
        expect(phone.map(follows)).toEqual([false, true]);
        expect(SHOTS.filter(x => x.device === 'tablet').some(follows)).toBe(false);
    });

    it('SITE-08: a picture is refused while a button reads otherwise, is not active, or is missing', () => {
        const tilt = shot('tilt');
        const follow = { text: 'Follow', active: true };
        const drawn = { text: 'Render', active: true };
        expect(
            shotProblems(tilt, {
                buttons: [follow, { text: '46°', active: true }, drawn],
                panelText: '',
                packText: '',
            }),
        ).toEqual([]);
        expect(
            shotProblems(tilt, {
                buttons: [follow, { text: 'Tilt', active: false }, drawn],
                panelText: '',
                packText: '',
            }),
        ).toEqual([
            '"Tilt 3D geometry…" reads "Tilt", not /^\\d+°$/',
            '"Tilt 3D geometry…" is not active',
        ]);
        expect(
            shotProblems(tilt, {
                buttons: [{ text: 'Follow', active: false }, undefined, drawn],
                panelText: '',
                packText: '',
            }),
        ).toEqual([
            '"Follow player position…" is not active',
            'no button "Tilt 3D geometry…" on the Map',
        ]);
    });

    it('SITE-09: what the pictures must show is what the words beside them speak of', () => {
        expect(shot('missions').quotes).toEqual(expect.arrayContaining(['On Map']));
        expect(shot('chat').quotes).toEqual(['Subtle', 'Guided', 'Direct']);
        expect(shot('chat').packQuotes?.length).toBeGreaterThan(0);
        expect(words(doc.querySelector('#tab-missions'))).toMatch(/Tap one to see it on the map/);
        expect(words(doc.querySelector('#tab-chat'))).toMatch(/how much each hint gives away/);
    });

    it('SITE-09: a picture is refused when its tab lacks a quote, its pack lacks a question, or the demo’s note is inside it', () => {
        const missions = shot('missions');
        const rows = (missions.quotes ?? []).join(' \n ');
        expect(shotProblems(missions, { panelText: rows, packText: '' })).toEqual([]);
        expect(
            shotProblems(missions, {
                panelText: rows.replace('Reach the exit', 'Reach the door'),
                packText: '',
            }),
        ).toEqual(['the missions tab does not show "Reach the exit"']);
        /* a quote that runs below the picture's crop is not in the picture */
        const pieces = (missions.quotes ?? []).map((text, i) => ({
            text,
            bottom: 100 + i * 50,
            heardOnly: false,
        }));
        expect(textInPicture(pieces, undefined)).toBe((missions.quotes ?? []).join(' '));
        expect(textInPicture(pieces, 100)).toBe(missions.quotes?.[0]);
        expect(
            shotProblems(missions, { panelText: textInPicture(pieces, 160), packText: '' }),
        ).toEqual([`the missions tab does not show "${missions.quotes?.[2]}"`]);
        /* nor is one that only a screen reader gets, wherever it lies */
        const heard = pieces.map((p, i) => ({ ...p, heardOnly: i === 1 }));
        expect(
            shotProblems(missions, { panelText: textInPicture(heard, undefined), packText: '' }),
        ).toEqual([`the missions tab does not show "${missions.quotes?.[1]}"`]);
        /* Ask Guide is not quoted: the demo's chat is off, so the app draws no ask button (CHAT-13) */
        expect(missions.quotes).not.toContain('Ask Guide');
        const chat = shot('chat');
        const height = chat.height ?? 0;
        const panelText = (chat.quotes ?? []).join(' ');
        const packText = JSON.stringify({ chips: chat.packQuotes });
        expect(shotProblems(chat, { panelText, packText, aboveTop: height })).toEqual([]);
        expect(
            shotProblems(chat, {
                panelText,
                packText: packText.replace('blue key', 'red key'),
                aboveTop: height,
            }),
        ).toEqual(['the pack has no "Where is the blue key?"']);
        expect(shotProblems(chat, { panelText, packText, aboveTop: height - 1 })).toEqual([
            `.chat-footer starts at ${height - 1}px, inside the picture's ${height}px`,
        ]);
        expect(shotProblems(chat, { panelText, packText })).toEqual([
            'no .chat-footer on the chat tab',
        ]);
    });
});
