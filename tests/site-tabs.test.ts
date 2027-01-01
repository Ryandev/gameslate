// @vitest-environment jsdom
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createElement, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PLUGIN_COMMAND, TABS, renderSitePage } from '../tools/site/page.mjs';
import {
    DEVICES,
    SHOTS,
    shotFile,
    shotProblems,
    textInPicture,
    type SiteShot,
} from '../tools/site/shots.mjs';
import { TAB_PICTURES, missingTabPictures } from '../tools/site/tab-pictures.mjs';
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

    it('SITE-07: each tab but Plugins shows a different game, credited, and never Freedoom', () => {
        const articles = [...doc.querySelectorAll('.track article')];
        const pictured = articles.filter(a => a.querySelector('.scr img'));
        expect(pictured.map(a => a.id)).toEqual(Object.keys(TAB_PICTURES).map(id => `tab-${id}`));
        expect(articles.filter(a => !pictured.includes(a)).map(a => a.id)).toEqual(['tab-plugins']);
        expect(words(doc.querySelector('#tab-plugins pre'))).toBe(PLUGIN_COMMAND);
        const credits = pictured.map(a => words(a.querySelector('figcaption')));
        expect(new Set(credits).size).toBe(credits.length);
        for (const c of credits) expect(c).toMatch(/^\S.* © \S/);
        for (const a of pictured) {
            expect(a.innerHTML).not.toMatch(/freedoom|doom/i);
            const img = a.querySelector('img');
            expect(img?.getAttribute('src')).toMatch(/^pictures\/tab-/);
            expect(img?.getAttribute('alt')?.length).toBeGreaterThan(30);
        }
    });

    it('SITE-07: a tab whose picture the build lacks shows its words, and no other picture', () => {
        const none = new DOMParser().parseFromString(
            renderSitePage(readSupport(), { readsEmulators: true }, missingTabPictures(null)),
            'text/html',
        );
        expect(none.querySelector('.track img')).toBeNull();
        for (const [id, p] of Object.entries(TAB_PICTURES))
            expect(words(none.querySelector(`#tab-${id} .scr`))).toBe(p.alt);
    });

    it('SITE-07: a folder is held to every file the tabs need, a phone’s too', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-pictures-'));
        const all = missingTabPictures(null);
        expect(all).toContain('tab-chat-phone.webp');
        for (const f of all) fs.writeFileSync(path.join(folder, f), '');
        expect(missingTabPictures(folder)).toEqual([]);
        fs.rmSync(path.join(folder, 'tab-map.webp'));
        expect(missingTabPictures(folder)).toEqual(['tab-map.webp']);
        fs.rmSync(folder, { recursive: true });
    });

    it('SITE-05: every picture taken from the demo is one the build takes, with a text alternative', () => {
        const files = SHOTS.map(s => `shots/${shotFile(s)}`);
        const shown = [...doc.querySelectorAll('img[src^="shots/"]')];
        expect(shown.length).toBeGreaterThan(1);
        for (const i of shown) {
            expect(files).toContain(i.getAttribute('src'));
            expect(i.getAttribute('alt')?.length).toBeGreaterThan(10);
        }
        expect(new Set(SHOTS.map(s => s.device))).toEqual(new Set(Object.keys(DEVICES)));
    });

    it('SITE-08: each picture of the Map reads the app’s own toolbar, whole, flat and drawn', () => {
        const { container } = render(createElement(Toolbar));
        const maps = SHOTS.filter(x => x.panel === 'map');
        expect(maps.length).toBeGreaterThan(1);
        for (const s of maps) {
            expect(s.checks).toHaveLength(3);
            const buttons = (s.checks ?? []).map(t => buttonSeen(container, t.title));
            expect(shotProblems(s, { buttons, panelText: '' }), s.id).toEqual([]);
        }
    });

    it('SITE-08: a picture is refused while a button reads otherwise, is active, or is missing', () => {
        const map = shot('map');
        const drawn = { text: 'Render', active: true };
        const follow = { text: 'Follow', active: false };
        const flat = { text: 'Tilt', active: false };
        const problems = (buttons: ({ text: string; active: boolean } | undefined)[]) =>
            shotProblems(map, { buttons, panelText: '' });
        expect(problems([drawn, follow, flat])).toEqual([]);
        expect(
            problems([drawn, { ...follow, active: true }, { text: '46°', active: true }]),
        ).toEqual([
            '"Follow player position…" is active',
            '"Tilt 3D geometry…" reads "46°", not /^Tilt$/',
            '"Tilt 3D geometry…" is active',
        ]);
        expect(problems([drawn, follow, undefined])).toEqual([
            'no button "Tilt 3D geometry…" on the Map',
        ]);
    });

    it('SITE-09: a picture is refused when its tab lacks a quote, is cut above it, or only says it aloud', () => {
        const missions = shot('missions');
        const quotes = missions.quotes ?? [];
        expect(quotes).toEqual(expect.arrayContaining(['On Map', 'Reach the exit']));
        /* Ask Guide is not quoted: the demo's chat is off, so the app draws no ask button (CHAT-13) */
        expect(quotes).not.toContain('Ask Guide');
        const rows = quotes.join(' \n ');
        expect(shotProblems(missions, { panelText: rows })).toEqual([]);
        expect(
            shotProblems(missions, { panelText: rows.replace('Reach the exit', 'Reach the door') }),
        ).toEqual(['the missions tab does not show "Reach the exit"']);
        const pieces = quotes.map((text, i) => ({ text, bottom: 100 + i * 50, heardOnly: false }));
        expect(textInPicture(pieces, 844)).toBe(quotes.join(' '));
        expect(shotProblems(missions, { panelText: textInPicture(pieces, 160) })).toEqual([
            `the missions tab does not show "${quotes[2]}"`,
        ]);
        const heard = pieces.map((p, i) => ({ ...p, heardOnly: i === 1 }));
        expect(shotProblems(missions, { panelText: textInPicture(heard, 844) })).toEqual([
            `the missions tab does not show "${quotes[1]}"`,
        ]);
    });
});
