// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SHOTS, TABS, renderSitePage, type SiteShot } from '../tools/site/page.mjs';
import { shotButtons, shotProblems, textInPicture } from '../tools/site/shots.mjs';
import { MAP_MODES, type MapMode } from '../packages/web/src/map/map-mode.js';
import { CameraTools } from '../packages/web/src/map/MapChrome.js';
import { TAB_LABEL } from '../packages/web/src/panels/ShellChrome.js';
import type { Camera3DAngles } from '../packages/web/src/map/map-projection.js';
import { render } from '../packages/web/src/testing/render.js';

/* The front page's section per tab and its pictures' states (docs/specs/site.md, #95). */
const doc = new DOMParser().parseFromString(renderSitePage(), 'text/html');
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
    it('SITE-07: a section per tab, by the tab bar’s names and in its order, each but Ref with its own picture', () => {
        const sections = [...doc.querySelectorAll('section[data-tab]')];
        expect(sections.map(s => s.getAttribute('data-tab'))).toEqual(Object.values(TAB_LABEL));
        for (const s of sections) {
            expect(words(s.querySelector('.kicker'))).toBe(s.getAttribute('data-tab'));
            expect(words(s.querySelector('.intro')).length).toBeGreaterThan(60);
            const pictures = [...s.querySelectorAll('img')].map(i => i.getAttribute('src'));
            if (s.getAttribute('data-tab') === 'Ref') {
                expect(pictures).toEqual([]);
                expect(words(s)).not.toMatch(/doom/i);
            } else {
                expect(pictures.length).toBeGreaterThan(0);
                for (const src of pictures) expect(src).toMatch(/^shots\/[a-z]+\.png$/);
            }
        }
        /* the hero is the Render map the Outline card points back to */
        expect(doc.querySelector('.hero img')?.getAttribute('src')).toBe(
            `shots/${shot('map').file}`,
        );
        /* every caption has words of its own */
        for (const c of doc.querySelectorAll('.hero figcaption, section[data-tab] figcaption')) {
            expect(words(c)).toMatch(/\w{3,}/);
            expect(words(c)).not.toMatch(/undefined/);
        }
        /* a tab's own picture is of that tab */
        for (const t of TABS.filter(x => x.shot)) {
            expect(shot(t.shot ?? '').panel).toBe(t.id);
            expect(doc.querySelector(`#${t.id} img`)?.getAttribute('src')).toBe(
                `shots/${shot(t.shot ?? '').file}`,
            );
        }
    });

    it('SITE-08: the Map’s section names Tilt, Render, Outline, Hybrid and Follow, each tool with its own picture of the Map', () => {
        const tools = [...doc.querySelectorAll('#map [data-tool]')];
        expect(tools.map(t => t.getAttribute('data-tool'))).toEqual(['tilt', 'outline', 'follow']);
        for (const t of tools) {
            const s = shot(t.getAttribute('data-tool') ?? '');
            expect(s.panel).toBe('map');
            expect(t.querySelector('img')?.getAttribute('src')).toBe(`shots/${s.file}`);
        }
        expect(tools.map(t => words(t.querySelector('h3')))).toEqual([
            'Tilt',
            'Render, Outline or Hybrid',
            'Follow',
        ]);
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
            for (const [i, b] of [...pressed.entries()].reverse()) {
                for (let n = 0; n < (s.toggles?.[i]?.backPresses ?? 1); n++) click(b);
            }
        }
        expect([...container.querySelectorAll('button')].map(b => b.textContent)).toEqual(
            expect.arrayContaining(['Tilt', 'Render', 'Follow']),
        );
    });

    it('SITE-08: no picture of the whole level comes after one with Follow, which leaves the map zoomed in', () => {
        const follows = (s: SiteShot) => (s.toggles ?? []).some(t => t.title.startsWith('Follow'));
        const firstFollow = SHOTS.findIndex(follows);
        expect(firstFollow).toBeGreaterThan(0);
        for (const s of SHOTS.slice(firstFollow).filter(x => x.panel === 'map')) {
            expect(follows(s), `${s.id} comes after a picture with Follow`).toBe(true);
        }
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

    it('SITE-09: what the page quotes of a tab is what the picture tool finds on it', () => {
        for (const t of TABS) {
            const quoted = [...t.text.matchAll(/“([^”]+)”/g)].map(m => m[1]);
            const s = t.shot ? shot(t.shot) : undefined;
            for (const q of quoted) {
                expect(
                    [...(s?.quotes ?? []), ...(s?.packQuotes ?? [])],
                    `${t.id}: “${q}”`,
                ).toContain(q);
            }
        }
        /* the buttons and choices the words name are among what the tool finds on the tab */
        expect(shot('missions').quotes).toEqual(expect.arrayContaining(['On Map']));
        expect(shot('chat').quotes).toEqual(expect.arrayContaining(['Subtle', 'Guided', 'Direct']));
        expect(shot('chat').packQuotes?.length).toBeGreaterThan(0);
    });

    it('SITE-09: a picture is refused when its tab lacks a quote, its pack lacks a question, or the demo’s note is inside it', () => {
        const missions = shot('missions');
        const rows = (missions.quotes ?? []).join(' \n ');
        expect(shotProblems(missions, { panelText: rows, packText: '' })).toEqual([]);
        expect(
            shotProblems(missions, {
                panelText: rows.replace('About 8 m north-west', 'About 9 m north-west'),
                packText: '',
            }),
        ).toEqual([
            'the missions tab does not show "About 8 m north-west of the Strength Symbiote"',
        ]);
        /* a quote that runs below the picture's crop is not in the picture */
        const pieces = (missions.quotes ?? []).map((text, i) => ({
            text,
            bottom: 100 + i * 50,
            heardOnly: false,
        }));
        expect(textInPicture(pieces, undefined)).toBe((missions.quotes ?? []).join(' '));
        expect(textInPicture(pieces, 100)).toBe(missions.quotes?.[0]);
        expect(
            shotProblems(missions, { panelText: textInPicture(pieces, 210), packText: '' }),
        ).toEqual([`the missions tab does not show "${missions.quotes?.[3]}"`]);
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
