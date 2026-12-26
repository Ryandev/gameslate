/*
 * A page that draws the real Ref panel and the real top bar with the real stylesheets, over a
 * made-up pack with a manual (the demo's packs have none: they come from released plugins).
 * Built and driven by tools/ui-check-manual.mjs. Every word and picture here is invented.
 */
import { createRoot } from 'react-dom/client';
import '../../packages/web/src/styles.css';
import '../../packages/web/src/widgets/guide.css';
import '../../packages/web/src/manual/manual.css';
import '../../packages/web/src/pad/pad.css';
import { ReferencePanel } from '../../packages/web/src/panels/ReferencePanel.tsx';
import { ManualBar } from '../../packages/web/src/manual/ManualBar.tsx';
import { TopBar } from '../../packages/web/src/panels/ShellChrome.tsx';
import { packData, state } from '../../packages/web/src/testing/fixtures.ts';
import { stubGuide } from '../../packages/web/src/testing/guide.ts';
import { scopeAt, underSpoilers } from '../../packages/web/src/testing/spoilers.tsx';

const para = n =>
    Array.from({ length: n }, (_, i) => `Another quiet line of the old tale, number ${i + 1}.`);
const gem = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M16 3 28 13 16 29 4 13Z" fill="#7a2a2a" stroke="#f2e9d3" stroke-width="2"/></svg>',
)}`;

/* long single words, as the real weapons have: on a phone tile they must not break mid-word */
const LONG = ['Broadsword', 'Pentagram', 'Crissaegrim', 'Hippogryph', 'Alucard Shield'];

const pack = packData({
    items: [
        { id: 'lamp', label: 'Lamp' },
        { id: 'key', label: 'Brass Key' },
    ],
    reference: [
        {
            id: 'lore',
            title: 'The backstory',
            entries: [
                {
                    id: 'a',
                    title: 'The Hollow Keep',
                    summary:
                        'Long before the roads, a keep stood on the marsh. Its lamps never went out.',
                    notes: para(14),
                },
                {
                    id: 'b',
                    title: 'The long winter',
                    summary: 'The marsh froze for nine years, and the keep went quiet.',
                    notes: para(16),
                },
            ],
        },
        {
            id: 'sofar',
            title: 'The story so far',
            entries: [
                {
                    id: 'c',
                    title: 'You reached the gate',
                    summary: 'The gate stood open, and nobody was there.',
                },
                {
                    id: 'd',
                    title: 'You lit the lamp',
                    summary: 'The first lamp caught, and the hall showed its stairs.',
                    when: { has: 'lamp' },
                },
            ],
        },
        {
            id: 'cast',
            title: 'Cast',
            entries: [
                {
                    id: 'k',
                    title: 'The keeper',
                    icon: 'crest',
                    summary: 'Holds the gate of the Hollow Keep and keeps its lamps lit.',
                    notes: ['Never leaves the gate.', 'Speaks only in short sentences.'],
                    area: 'The gate',
                },
                {
                    id: 'd',
                    title: 'The pale duke',
                    icon: 'crest',
                    summary: 'Waits in the cellar, under the marsh.',
                    area: 'The cellar',
                    revealWhen: { flag: 'cellar' },
                },
            ],
        },
        {
            id: 'relics',
            title: 'Relics',
            entries: [
                {
                    id: 'lamp',
                    title: 'The Lamp',
                    icon: 'crest',
                    summary: 'Lights the dark rooms of the keep and shows the hidden stairs.',
                    where: 'In the gate house',
                    area: 'The gate',
                },
                {
                    id: 'crown',
                    title: 'The Crown',
                    icon: 'crest',
                    summary: 'Heavy and cold, and not meant for living heads.',
                    area: 'The cellar',
                    revealWhen: { flag: 'cellar' },
                },
            ],
        },
        {
            id: 'weapons',
            title: 'Weapons',
            entries: Array.from({ length: 63 }, (_, i) => ({
                id: `w${i}`,
                title: LONG[i] ?? `Weapon ${i + 1}`,
                /* some have no picture, one has rows, as the real ones do */
                ...(i % 9 === 4 ? {} : { icon: 'crest' }),
                summary: 'Thrown or swung; it does what a weapon does.',
                ...(i === 0
                    ? {
                          rows: [
                              { label: 'Throw', detail: 'Down, forward, attack: spins ahead.' },
                              { label: 'Swing', detail: 'Attack alone.' },
                          ],
                      }
                    : {}),
            })),
        },
        {
            id: 'spells',
            title: 'Spells',
            entries: [
                {
                    id: 'spark',
                    title: 'Spark',
                    summary: 'A small flash that wakes the lamps.',
                    sequence: ['down', 'down-forward', 'forward', 'A'],
                    item: 'lamp',
                },
                {
                    id: 'gale',
                    title: 'Gale',
                    summary: 'A wind that blows the mist away.',
                    notes: ['Costs two hearts.'],
                    sequence: ['up', 'back', 'forward'],
                    area: 'The tower',
                    revealWhen: { flag: 'tower' },
                },
            ],
        },
        {
            id: 'castle',
            title: 'Castle',
            entries: [
                {
                    id: 'gate',
                    title: 'The Iron Gate',
                    summary: 'Barred from within, and rusted shut.',
                    notes: ['The key turns the second lock first, then the first.'],
                    needs: ['key', 'lamp'],
                },
                {
                    id: 'mist',
                    title: 'The Mist',
                    summary: 'Thick as wool; no lamp can pierce it.',
                    needs: ['lamp'],
                    done: { flag: 'mist' },
                },
                { id: 'wall', title: 'The Cracked Wall', needsText: 'Something that bursts.' },
                {
                    id: 'vault',
                    title: 'The Vault',
                    summary: 'Sealed since the winter.',
                    needs: ['key'],
                    area: 'The cellar',
                    revealWhen: { flag: 'cellar' },
                },
            ],
        },
        {
            id: 'pad',
            title: 'Pad',
            pad: 'ps',
            entries: [
                {
                    id: 'p',
                    title: 'Moves',
                    rows: [
                        { label: 'Jump', detail: 'Jump up from the ground', buttons: ['Cross'] },
                        { label: 'Attack', detail: 'Swing the lamp', buttons: ['Square'] },
                        { label: 'Guard', detail: 'Hold to raise the shield', buttons: ['R1'] },
                    ],
                },
                {
                    id: 'hearts',
                    title: 'Hearts',
                    summary: 'Spent on the sub-weapon; small ones give one, large ones five.',
                },
                {
                    id: 'poison',
                    title: 'Poison',
                    summary: 'Drains your life slowly until it wears off.',
                    area: 'The marsh',
                    revealWhen: { flag: 'cellar' },
                },
            ],
        },
    ],
    actorNotes: {
        file: 'enemies.json',
        reference: {
            id: 'enemies',
            title: 'Enemies',
            intro: 'Everything you have met in the keep, and where.',
            filters: [
                {
                    id: 'kind',
                    label: 'Kind',
                    choices: [
                        { id: 'common', label: 'Common' },
                        { id: 'boss', label: 'Bosses' },
                    ],
                },
            ],
        },
    },
    manual: {
        logo: 'crest',
        sections: [
            { id: 'story', title: 'Story', kind: 'story', ref: 'lore', soFar: 'sofar' },
            { id: 'cast', title: 'Characters', kind: 'people', ref: 'cast' },
            { id: 'pad', title: 'Controls', kind: 'controls', ref: 'pad', pad: 'ps' },
            {
                id: 'screen',
                title: 'On screen',
                kind: 'onScreen',
                picture: 'hud',
                callouts: [
                    { label: 'Life', text: 'The red bar: how much you can take.', at: [0.18, 0.1] },
                    { label: 'Magic', text: 'The blue bar, spent on spells.', at: [0.18, 0.3] },
                    {
                        label: 'Hearts',
                        text: 'The small count, spent on the sub-weapon.',
                        at: [0.82, 0.1],
                    },
                    { label: 'Sub-weapon', text: 'The one you hold now.', at: [0.82, 0.3] },
                    { label: 'Score', text: 'Points so far, shown at the foot of the screen.' },
                ],
            },
            { id: 'relics', title: 'Relics', kind: 'items', ref: 'relics' },
            { id: 'weapons', title: 'Weapons', kind: 'items', ref: 'weapons' },
            { id: 'spells', title: 'Spells', kind: 'moves', ref: 'spells' },
            { id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' },
            { id: 'castle', title: 'Castle', kind: 'obstacles', ref: 'castle' },
        ],
    },
});

const actors = {
    bat: {
        name: 'Bat',
        hp: 2,
        seenWhen: { flag: 'bat' },
        picture: 'bat',
        filters: { kind: ['common'] },
    },
    ghoul: {
        name: 'Ghoul',
        hp: 9,
        seenWhen: { flag: 'ghoul' },
        picture: 'ghoul',
        filters: { kind: ['boss'] },
    },
    skeleton: { name: 'Skeleton', hp: 6, seenWhen: { flag: 'skeleton' }, picture: 'skeleton' },
};

/* what Ref shows today, for the browser check that the manual loses none of it: the entries'
 * titles, an entry drawn on the pad by its rows' names, and the enemies' names */
window.__refTitles = [
    ...pack.catalogue.reference.flatMap(s =>
        s.entries.flatMap(e => {
            const drawn = (e.rows ?? []).filter(r => (r.buttons?.length ?? 0) > 0);
            return drawn.length > 0 ? drawn.map(r => r.label) : [e.title];
        }),
    ),
    ...Object.values(actors).map(a => a.name),
];

const query = new URLSearchParams(location.search);
const full = query.get('save') === 'full';
/* only the story page is built so far, so a bar long enough to slide is the bar alone */
const many = Array.from('ABCDEFGHI', (c, i) => ({
    id: `s${i}`,
    title: `Section ${c}`,
    kind: 'story',
}));
const saved = state({
    inventory: full ? ['lamp', 'key'] : [],
    flags: { cellar: full, mist: full, tower: full, bat: true, ghoul: full, skeleton: full },
});
/* 1024 x 960, not 16:9: the real one is nearly square, and the marks must sit on the picture */
const hud = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="960" viewBox="0 0 1024 960"><rect width="1024" height="960" fill="#1b1b2a"/><rect x="128" y="96" width="288" height="32" fill="#a33"/><rect x="128" y="288" width="288" height="32" fill="#36a"/><rect x="768" y="96" width="128" height="32" fill="#aa6"/><rect x="768" y="288" width="96" height="76" fill="#888"/></svg>',
)}`;
const guide = stubGuide({
    iconSrc: id => (id === 'hud' ? hud : gem),
    itemLabel: id => pack.catalogue.items.find(i => i.id === id)?.label ?? id,
});
createRoot(document.getElementById('app')).render(
    <div className="fm-shell">
        <TopBar
            enabledPanels={['map', 'inventory', 'missions', 'reference', 'chat']}
            current="reference"
            tabsDisabled={false}
            onSelect={() => undefined}
            onOpenSettings={() => undefined}
            logo={null}
            tabIconSrc={() => null}
            titles={{}}
            guides={[]}
            onAddGuide={() => undefined}
        />
        <main className="fm-main">
            {query.get('bar') === 'many' ? (
                <section className="standalone-panel inv-panel quickref-panel ref-manual">
                    <div className="p-body">
                        <ManualBar
                            sections={many}
                            current="s7"
                            onPick={() => undefined}
                            logoSrc={gem}
                            onLogo={() => undefined}
                        />
                    </div>
                </section>
            ) : (
                underSpoilers(
                    <ReferencePanel
                        titleStrip={null}
                        openPanelOptions={null}
                        setOpenPanelOptions={() => undefined}
                        pack={pack}
                        packLoading={false}
                        gameState={saved}
                        refOpen={{}}
                        onToggleSection={() => undefined}
                        guide={guide}
                        actorNotes={actors}
                        actorPictureSrc={p => (p ? gem : null)}
                    />,
                    scopeAt('left', { state: saved }),
                )
            )}
        </main>
    </div>,
);
