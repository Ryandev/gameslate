/*
 * The pad check's page: the real PadPanel (docs/specs/pad-ref.md, PADREF-48) bundled for a browser
 * with a Castlevania-LIKE fixture (made-up names): jump, a second jump with a relic, a super jump
 * (a motion, a press, MP), swimming (three relics), a shield, changing back (pressed again), and
 * two forms as sets. One relic is hidden, so one chip is "?", and one is "not found yet". Split from ui-check-pad-phone.mjs so
 * a test can build it without a browser.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** the console a pad is drawn for: a set about a pad is titled with it, never with another's */
export const CONSOLE = { ps: 'PlayStation', n64: 'N64' };
export const onConsole = pad => {
    if (!(pad in CONSOLE)) throw new Error(`no console name for pad ${pad}`);
    return `On the ${CONSOLE[pad]}`;
};

export const ENTRY = `
import { createRoot } from 'react-dom/client';
import { PADS, ReferenceEntrySchema } from '@mabelguide/sdk';
import { PadPanel } from './packages/web/src/pad/PadPanel.tsx';

const NAMES = { leap: 'Leap Stone', boots: 'Gravity Boots', skill: 'Skill of Wolf', symbol: 'Holy Symbol' };
const row = (label, buttons, extra = {}) => ({ label, detail: label + ', in full', short: label, buttons, ...extra });
const entry = (id, title, rows) => ReferenceEntrySchema.parse({ id, title, pad: 'ps', rows });
const entries = [
    entry('foot', 'On foot', [
        row('Jump', ['Cross']),
        row('Jump again', ['Cross'], { when: ['pressed again', 'in the air'], needs: ['leap'] }),
        row('Jump higher', ['Cross'], { when: ['held'] }),
        /* the longest motion a pack may write: eight steps (ROW_SEQUENCE_MAX) */
        row('Wing Smash: roll, then let go', ['Cross'], {
            when: ['held'],
            sequence: ['up', 'right', 'down', 'left', 'up-forward', 'down-forward', 'back', 'forward'],
        }),
        row('Drop through a floor', ['Cross'], { with: ['dpad'], withDirection: 'down' }),
        row('Flying kick', ['Cross'], { with: ['dpad'], withDirection: 'down', when: ['in the air'] }),
        row('Throw', ['Square', 'Circle'], { with: ['dpad'], withDirection: 'up' }),
        row('Super jump', ['Cross'], { sequence: ['down', 'up'], needs: ['boots'], also: ['MP'] }),
        row('Swim', ['Circle'], { when: ['in water'], needs: ['wolf', 'skill', 'symbol'], also: ['Deep water'] }),
        row('Guard', ['L1'], { also: ['A shield in that hand'] }),
        row('Slash', ['Square']),
        row('Fireball', ['Triangle'], { sequence: ['down', 'down-forward', 'forward'], also: ['Hearts'] }),
    ]),
    ReferenceEntrySchema.parse({
        id: 'sixty-four',
        title: ${JSON.stringify(onConsole('n64'))},
        pad: 'n64',
        rows: [
            row('Swing', ['B']),
            row('Talk, open, grab', ['A']),
            row('Raise your shield', ['R']),
            row('Lock on', ['Z']),
            row('Walk or run', ['stick']),
            row('Look', ['cup']),
            row('Crouch camera', ['cdown']),
            row('Use an item', ['cleft', 'cright']),
            row('Open the menu', ['start']),
        ],
    }),
    entry('bat', 'As a bat', [
        row('Flap', ['Cross']),
        row('Change back', ['Triangle'], { when: ['pressed again'] }),
    ]),
];

window.mountPad = (node) =>
    createRoot(node).render(
        <PadPanel pad="ps" entries={entries} view={() => 'shown'} needName={id => (id === 'wolf' ? null : NAMES[id] ?? null)} needMissing={id => id === 'symbol'} />,
    );

/* each pad with one button used, so all its others are the ones nothing uses (PADREF-98) */
window.PAD_IDS = Object.keys(PADS);
/* a pad with every button in use, so every line it has is drawn (PADREF-04) */
window.mountAll = (node, pad) => {
    const rows = PADS[pad].buttons.map(b => row(b.name, [b.id]));
    createRoot(node).render(
        <PadPanel pad={pad} entries={[ReferenceEntrySchema.parse({ id: 'all', title: 'All', pad, rows })]} view={() => 'shown'} needName={() => null} />,
    );
};
window.mountUnused = (node, pad) => {
    const rows = [row('Go', [PADS[pad].buttons[0].id])];
    createRoot(node).render(
        <PadPanel pad={pad} entries={[ReferenceEntrySchema.parse({ id: 'go', title: 'Go', pad, rows })]} view={() => 'shown'} needName={() => null} />,
    );
};
`;

/** The entry bundled for a browser: JS text that defines `window.mountPad(node)`. */
export async function bundle() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'pad-phone-entry.tsx',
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
