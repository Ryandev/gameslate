#!/usr/bin/env node
/*
 * Offline check that a button which only asks the chat is drawn only while the chat can be asked
 * (docs/specs/chat.md, CHAT-13), and that the room it leaves closes up, at a phone (390 px) and iPad
 * landscape (1180 x 820), in the real built CSS. The real MissionList, InventoryLayouts (an item's
 * detail), a Ref card's action row (AskAction), the Map's tools (Nudge) and its NudgeCard are drawn twice, with an AI
 * set up and with none (the provider the app gives the page), and measured with
 * getBoundingClientRect: with an AI each page draws its ask button; with none no button asks the chat
 * and no action row is left empty with a height of its own. No screenshot is taken, so no baseline
 * is touched. Run `yarn build:web` first, then `node tools/ui-check-ask-hidden.mjs`.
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

/* the buttons that only ask the chat, by their words */
const ASKING =
    /^Ask Guide$|Ask about this|^Ask AI$|Ask in Chat|Continue in Chat|Where next\?|^Nudge$/;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AiReadyContext } from './packages/web/src/chat/canAsk.tsx';
import { MissionList } from './packages/web/src/widgets/MissionList.tsx';
import { InventoryLayouts } from './packages/web/src/widgets/InventoryLayouts.tsx';
import { AskAction } from './packages/web/src/widgets/GuideBits.tsx';
import { NudgeCard } from './packages/web/src/chat/NudgeCard.tsx';
import { MapTopBar } from './packages/web/src/map/MapChrome.tsx';
import { AskThis } from './packages/web/src/manual/AskThis.tsx';

const noop = () => undefined;
const guide = {
    iconFor: () => null, iconSrc: () => null, itemLabel: id => id, pinHere: () => null,
    routeTo: noop, locationName: () => undefined, isHere: () => false, ask: noop, keyNames: [],
};
const catalogue = {
    items: [{ id: 'sword', label: 'Sword' }], counters: [], flagSets: [],
    inventoryLayouts: [{ kind: 'slotGrid', id: 'pouch', title: 'Pouch', columns: 3, slots: ['sword'] }],
    missions: [{ id: 'escort', title: 'Escort the convoy', group: 'main', done: { flag: 'x' }, ask: 'How?' }],
    collectibles: [], reference: [], chips: [], pinRules: [],
};
const state = {
    phase: 'in_stage', provenance: { source: 'ram', asOf: 0 }, locationId: 'temple', position: null,
    inventory: [], objectives: {}, flags: {},
};
const ctx = { catalogue, state, flags: {}, counters: {}, objectives: {}, inventory: new Set() };

function Scene({ id }) {
    return (
        <div id={id} className="fm-main" style={{ width: '100%', padding: 8 }}>
            <MissionList missions={catalogue.missions} group="main" state={state} ctx={ctx} hideDone={false} onAsk={noop} guide={guide} />
            <InventoryLayouts catalogue={catalogue} state={state} iconUrl={() => null} onAsk={noop}
                onOpenCounter={noop} guide={guide} checklistSets={new Set()} hideFound={false} />
            <div className="guide-entry-body"><div className="guide-acts"><AskAction guide={guide} prompt="What?" /></div></div>
            <div className="ref-manual"><div className="ref-page"><AskThis guide={guide} title="The Lamp" /></div></div>
            <MapTopBar floors={[]} activeFloorId="f" onSelectFloor={noop} noteActive={false} onNote={noop}
                nudgeActive={false} onNudge={noop} place={{ title: 'Town' }} optionsOpen={false} onToggleOptions={noop} />
            <NudgeCard card={{ title: 'Nudge', text: 'Go on.', loading: false, tier: 1,
                actions: [{ kind: 'followup', id: 'a', label: 'Where next?', prompt: 'next' }] }}
                trail={null} position={null} unitsPerMeter={undefined} onTriggerWayfind={noop}
                onContinueNudgeInChat={noop} onUpgradeNudge={noop} onDismissNudgeCard={noop} />
        </div>
    );
}
window.mount = ai => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    flushSync(() => createRoot(host).render(
        <AiReadyContext.Provider value={ai}><Scene id="scene" /></AiReadyContext.Provider>,
    ));
    document.querySelector('#scene .mm-mask-slot')?.click();
};
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'ask-hidden.tsx' },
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

/* runs in the page: the asking buttons drawn, and the action rows that take room with nothing in them */
function measure(asking) {
    const re = new RegExp(asking);
    const scene = document.getElementById('scene');
    const buttons = [...scene.querySelectorAll('button')]
        .filter(b => re.test(b.textContent.trim()))
        .map(b => b.textContent.trim());
    const rows = [
        ...scene.querySelectorAll('.guide-acts, .bomber-actions, .nudge-suggestions-stack'),
    ]
        .filter(row => row.children.length === 0)
        .map(row => ({ cls: row.className, height: row.getBoundingClientRect().height }));
    /* MAP-10: the button's word, drawn or dropped to its icon */
    const word = scene.querySelector('.tool-btn[aria-label="Nudge"] > span');
    return { buttons, rows, nudgeWord: word ? word.getClientRects().length > 0 : null };
}

/* what is wrong with one drawing of the pages */
function judge(at, ai, m) {
    if (ai)
        return m.buttons.length >= 7
            ? []
            : [
                  `${at}: only ${m.buttons.length} asking buttons drawn (${m.buttons.join(', ')}), want a mission, an item, Ask about this, a manual card's, the nudge's two and the Map's Nudge`,
              ];
    return [
        ...(m.buttons.length > 0 ? [`${at}: asking buttons drawn: ${m.buttons.join(', ')}`] : []),
        ...m.rows
            .filter(row => row.height > 0)
            .map(row => `${at}: an empty row (${row.cls}) takes ${row.height}px`),
    ];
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
            for (const ai of [true, false]) {
                await page.evaluate(on => window.mount(on), ai);
                const m = await page.evaluate(measure, ASKING.source);
                measured++;
                if (ai && m.nudgeWord !== win.width > 520)
                    failures.push(`${win.name}: MAP-10: Nudge's word is ${m.nudgeWord}`);
                failures.push(...judge(`${win.name}, ${ai ? 'an AI set up' : 'no AI'}`, ai, m));
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-ask-hidden: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-ask-hidden: ${measured} layouts measured, no asking button without an AI, no empty row left`,
    );
}

await main();
