/*
 * The Missions pictures check's page, drawn offline: the real Walkthrough bundled and rendered to
 * markup, as ui-check-map-bars-entry.mjs does for the Map's bars. Made-up steps and pictures, no
 * game's data. `matchMedia` is the page's width (a phone is narrow, an iPad wide) while it draws.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ENTRY = `
import { renderToStaticMarkup } from 'react-dom/server';
import { Walkthrough } from './packages/web/src/widgets/Walkthrough.tsx';
import { MissionList, TimelineList } from './packages/web/src/widgets/MissionList.tsx';
import { stubGuide } from './packages/web/src/testing/guide.ts';
import { state } from './packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';

const svg = (fill) => 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="' + fill + '"/></svg>');
const ART = { place: { url: svg('#3b5a3b'), at: { fu: 0.4, fv: 0.6 } }, subjects: [svg('#a33'), svg('#33a')] };
const step = (id, title, done) => ({ id, title, text: 'Directions for ' + title + '.', done: { flag: id }, pinId: id });
const walkthrough = { chapters: [
    { id: 'first', title: 'The Courtyard', steps: [step('c1', 'Cross the bridge', true), step('c2', 'Open the gate', true)] },
    { id: 'second', title: 'The Keep', steps: [
        step('k1', 'Take the key', true), step('k2', 'Climb the tower', true), step('k3', 'Defeat the Axe Knight'),
        step('k4', 'Find the cellar'), step('k5', 'Light the four braziers in the hall'), step('k6', 'Reach the clock'),
    ] },
] };
const s = state({ flags: { c1: true, c2: true, k1: true, k2: true, k3: false, k4: false, k5: false, k6: false } });

/** MISSIONS-51: Clear times, an entry with a time and a picture beside it, one without a picture */
export function clearTimes() {
    const timeline = { id: 'sotn_clear_times', title: 'Clear times', entries: [
        { id: 'a', title: 'Dracula', when: '12:04', status: 'done', shows: [{ actor: 'a' }] },
        { id: 'b', title: 'Slogra and Gaibon, the two bosses of the Marble Gallery', when: '3:41', status: 'done', shows: [{ actor: 'b' }] },
        { id: 'c', title: 'Galamoth', when: '', status: 'later', shows: [{ actor: 'c' }] },
    ] };
    return renderToStaticMarkup(
        <TimelineList timeline={timeline} onAsk={() => undefined} guide={stubGuide({ showPictures: () => [svg('#a33')] })} />,
    );
}

/** MISSIONS-77: a list that is only values under a heading beside a sentence, a list with statuses, one with a long heading */
export function values() {
    const line = { when: 'To pay the debt: 16, 45', ask: undefined };
    const best = { id: 'best', title: 'Best results', subtitle: 'Every save on this memory card, the fewest first', entries: [
        { id: 'a', title: 'Days spent', ...line }, { id: 'b', title: 'Lost to fire', ...line },
    ] };
    const levels = { id: 'levels', title: 'Levels', subtitle: 'Kills', entries: [
        { id: 'c', title: 'The Gate', when: '20/20', status: 'done' }, { id: 'd', title: 'The Yard', when: '12/20', status: 'partial' },
    ] };
    const long = { id: 'long', title: 'Everything that is still to be found in the valley on the far side', entries: [{ id: 'e', title: 'A chest', when: '1 left' }] };
    return renderToStaticMarkup(<>{[best, levels, long].map(t => <TimelineList key={t.id} timeline={t} onAsk={() => undefined} />)}</>);
}

/** MISSIONS-60: a quest with a picture, one without, one with a piece of map and a "?" */
export function sideQuests() {
    const quest = (id, over) => ({ id, title: 'The trade of ' + id + ' on the long road round the lake', group: 'side', done: { flag: 'k3' }, detail: 'By the mill.', ...over });
    const missions = [
        quest('shown', { shows: [{ icon: 'a' }] }), quest('plain'),
        quest('placed', { pins: [{ pinId: 'p', locationId: 'l' }] }), quest('kept', { revealWhen: { flag: 'k4' } }),
    ];
    const guide = stubGuide({ showPictures: () => [svg('#a33')], pinPlace: () => ART.place });
    return renderToStaticMarkup(underSpoilers(
        <MissionList missions={missions} group="side" state={s} ctx={{}} hideDone={false} onAsk={() => undefined} guide={guide} />,
        scopeAt('left', { state: s }),
    ));
}

/** the walkthrough as drawn on a wide or a narrow screen at a spoiler level; withArt false is a pack with no pictures */
export function drawn({ wide, withArt, level = 'all', reveals = [] }) {
    globalThis.matchMedia = () => ({ matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined });
    const guide = stubGuide(withArt ? { stepArt: () => ART } : {});
    return renderToStaticMarkup(underSpoilers(
        <Walkthrough walkthrough={walkthrough} state={s} ctx={{}} guide={guide} shuffling="plain" />,
        scopeAt(level, { state: s, reveals }),
    ));
}
`;

/** `dir` must sit inside the repo so the bundle's requires resolve; a name of its own per call (DEMO-61). */
export async function load(dir = path.join(ROOT, '.harness')) {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'missions-pictures-entry.tsx',
        },
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'node',
        jsx: 'automatic',
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `missions-pictures-entry-${process.pid}-${randomUUID()}.cjs`);
    fs.writeFileSync(file, out.outputFiles[0].text);
    try {
        return createRequire(import.meta.url)(file);
    } finally {
        fs.rmSync(file, { force: true });
    }
}
