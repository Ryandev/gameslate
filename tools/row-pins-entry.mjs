/*
 * The page row-pins.mjs measures, bundled for a browser: the real side quest and timeline rows
 * mounted for real, so the keys and a tap do what they do in the app. Made-up quests, no game's
 * data.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MissionList, TimelineList } from './packages/web/src/widgets/MissionList.tsx';
import { stubGuide } from './packages/web/src/testing/guide.ts';
import { pin, state } from './packages/web/src/testing/fixtures.ts';
import { scopeAt, underSpoilers } from './packages/web/src/testing/spoilers.tsx';

/* every row has its picture (MISSIONS-59): what stands beside it is measured with it there */
const PLACE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>');
const LONG = 'Bring the letter from the old mill to the ferryman before the evening bell rings. '.repeat(2);
const pins = [{ pinId: 'ferryman', locationId: 'harbour' }];
const steps = [{ id: 'a', label: 'Take the letter', done: { flag: 'a' } }, { id: 'b', label: 'Give it to the ferryman', done: { flag: 'b' } }];
const missions = [
    { id: 'plain', title: 'The ferry', group: 'side', done: { flag: 'x' }, pins },
    { id: 'full', title: 'The trade of the long road round the lake', group: 'side', done: { flag: 'x' }, where: LONG, needsText: LONG, detail: LONG, steps, pins, ask: 'How?' },
    { id: 'far', title: 'The miller', group: 'side', done: { flag: 'x' }, where: LONG, pins: [{ pinId: 'miller', locationId: 'mill' }] },
];
const entry = { title: 'The ferryman and the miller of the lake', when: 'Second day, 14:00 to 16:00', status: 'now', pins, ask: 'How?' };
const timeline = { id: 't', title: 'Notebook', entries: [{ ...entry, id: 'plain' }, { ...entry, id: 'full', where: LONG, reward: LONG, detail: LONG }] };

window.mountRows = () => {
    window.opened = [];
    document.body.innerHTML = '<div id="host"></div>';
    const s = state({ flags: { x: false, a: true, b: false } });
    const guide = stubGuide({ pinPlace: () => ({ url: PLACE, at: { fu: 0.5, fv: 0.5 } }), pinHere: id => (id === 'miller' ? null : pin(id)), locationName: () => 'The Old Mill by the Long Lake', routeTo: lm => window.opened.push(lm.id) });
    flushSync(() => createRoot(document.getElementById('host')).render(
        <section className="standalone-panel inv-panel missions-panel"><div className="p-body">
            {underSpoilers(<>
                <TimelineList timeline={timeline} onAsk={() => undefined} guide={guide} state={s} ctx={{}} />
                <MissionList missions={missions} group="side" state={s} ctx={{}} hideDone={false} onAsk={() => undefined} guide={guide} />
            </>, scopeAt('all', { state: s }))}
        </div></section>,
    ));
};
`;

/** The page's script, for a <script> of its own. */
export async function rowPinsScript() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'row-pins-entry.tsx',
        },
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
