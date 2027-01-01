import type {
    Catalogue,
    CustomMapPin,
    GameManifest,
    GameState,
    HintGraph,
    RoomThing,
    SpoilerLevel,
    WalkthroughStep,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { promptParts } from '../testing/chatCase.js';
import { oneLayerMap, packData, pin, pos, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { fitList, PROMPT_LIMITS } from './prompt-limits.js';
import type { SystemPromptParams } from './prompt-params.js';
import { whereFrom } from './prompt-room.js';
import { buildSpoilerSafeSystemPrompt, withinWhole, type Droppable } from './system-prompt.js';

/* GUIDE, ROOM and REF as a question sends them, and their limits (CHAT-14 to CHAT-27), over a
 * made-up game. */

const HOW_NEXT = 'Turn the crank three times.';
const HOW_BEFORE = 'Slide under the gate.';
const HOW_AFTER = 'Ring the bell twice.';
const catalogue: Partial<Catalogue> = {
    items: [
        { id: 'crank', label: 'Crank' },
        { id: 'horn', label: 'Horn' },
        { id: 'boots', label: 'Boots' },
    ],
    walkthrough: {
        chapters: [
            {
                id: 'mill',
                title: 'The Mill',
                locationId: 'mill',
                steps: [
                    {
                        id: 'gate',
                        title: 'Pass the gate',
                        text: HOW_BEFORE,
                        done: { flag: 'gate' },
                    },
                    {
                        id: 'wheel',
                        title: 'Start the wheel',
                        text: HOW_NEXT,
                        done: { flag: 'wheel' },
                        needs: ['crank', 'horn'],
                    },
                    {
                        id: 'bell',
                        title: 'Wake the miller',
                        text: HOW_AFTER,
                        done: { flag: 'bell' },
                    },
                ],
            },
        ],
    },
    reference: [
        {
            id: 'moves',
            title: 'Moves',
            pad: 'n64',
            entries: [
                {
                    id: 'stomp',
                    title: 'Stomping',
                    item: 'boots',
                    summary: 'Presses heavy things.',
                    rows: [
                        { label: 'Stomp', detail: 'Hold A, tap B.', buttons: ['B'], with: ['A'] },
                    ],
                },
                {
                    id: 'horn_use',
                    title: 'Horn',
                    item: 'horn',
                    summary: 'Calls the ferry.',
                    revealWhen: { has: 'horn' },
                },
                { id: 'owl', title: 'Grey Owl', summary: 'Hates light.', droppedBy: 'OWL-DROP' },
                { id: 'rake', title: 'Garden Rake', summary: 'Never asked about.' },
            ],
        },
    ],
    roomThings: [
        {
            id: 'plate',
            name: 'Heavy plate',
            workedBy: 'a stomp',
            does: 'Raises the block beside it.',
            note: 'Lasts ten seconds.',
            states: { used: 'pressed', unused: 'not pressed' },
            reference: 'stomp',
        },
        { id: 'block', name: 'Stone block', states: { used: 'raised', unused: 'down' } },
        { id: 'secret', name: 'Hidden lever' },
        { id: 'gate', name: 'Gate', states: { used: 'open', unused: 'shut' } },
    ],
};

const thing = (id: string, kind: string, over: Partial<RoomThing> = {}): RoomThing => ({
    id,
    kind,
    room: 8,
    world: [0, 0, -200],
    ...over,
});
const THINGS: RoomThing[] = [
    thing('b1', 'block', { usedWhen: { flag: 'pressed' } }),
    thing('p1', 'plate', {
        world: [0, 0, 0],
        usedWhen: { flag: 'pressed' },
        changes: ['b1', 's1'],
    }),
    thing('s1', 'secret', { world: [0, 0, 100], revealWhen: { flag: 'lever_seen' } }),
    thing('far', 'plate', { room: 9 }),
    thing('odd', 'unheard_of'),
];

function manifestWith(things: RoomThing[], pins = [pin('door', { label: 'Mill Door' })]) {
    const map = oneLayerMap(pins);
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: ['location'],
        locations: {
            mill: {
                name: 'The Mill',
                map: { ...map, layers: map.layers.map(l => ({ ...l, things })) },
            },
        },
        items: {},
    };
    return manifest;
}

const FLAGS = { gate: true, wheel: false, bell: false, pressed: false, lever_seen: false };
const IN_ROOM: Partial<GameState> = {
    locationId: 'mill',
    position: pos(0, 0, 0, 8),
    inventory: ['crank'],
    flags: FLAGS,
};

interface Over extends Partial<SystemPromptParams> {
    level?: SpoilerLevel;
    game?: Partial<GameState>;
    reveals?: string[];
    here?: string;
    pack?: SystemPromptParams['pack'];
}
function prompt({ level = 'left', game = {}, reveals = [], here, ...over }: Over = {}): string {
    const s = state({ ...IN_ROOM, ...game });
    const manifest = over.manifest ?? manifestWith(THINGS);
    const pack = over.pack ?? packData(catalogue);
    return buildSpoilerSafeSystemPrompt({
        manifest,
        hintGraph: null,
        state: s,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        spoilers: scopeAt(level, {
            catalogue: pack.catalogue,
            state: s,
            manifest,
            reveals,
            ...(here === undefined ? {} : { here }),
        }),
        ...over,
        pack,
    });
}
const part = (text: string, name: string) => promptParts(text).find(p => p.name === name)?.text;
/* the made-up game with part of its catalogue changed */
const withCatalogue = (over: Partial<Catalogue>) => ({
    pack: packData({ ...catalogue, ...over }),
});
/* eslint-disable-next-line @typescript-eslint/no-unsafe-return -- a test reads the section's JSON */
const json = (text: string, name: string) => JSON.parse(part(text, name) ?? 'null');

type Chapter = NonNullable<Catalogue['walkthrough']>['chapters'][number];

describe('GUIDE', () => {
    it('CHAT-14: Next’s title, and its needs as have or missing', () => {
        expect(json(prompt(), 'GUIDE').next).toMatchObject({
            title: 'Start the wheel',
            needs: [
                { item: 'Crank', held: 'have' },
                { item: 'Horn', held: 'missing' },
            ],
        });
    });

    it('CHAT-14: at "Only what I’ve found" the title alone', () => {
        expect(json(prompt({ level: 'found' }), 'GUIDE').next).toEqual({
            title: 'Start the wheel',
        });
    });

    it('CHAT-14: finished says so; no walkthrough, no section', () => {
        const done = prompt({ game: { flags: { gate: true, wheel: true, bell: true } } });
        expect(json(done, 'GUIDE')).toEqual({ status: 'Every step the game tracks is done.' });
        expect(part(prompt({ pack: packData({}) }), 'GUIDE')).toBeUndefined();
    });

    /* a chapter of its own after the mill, as `over` has it */
    const withCave = (over: Partial<Chapter>, extra: Over = {}): Over => {
        const cave = {
            id: 'cave',
            title: 'The Cave',
            steps: [
                { id: 'dive', title: 'Dive in', text: 'Hold your breath.', done: { flag: 'dive' } },
            ],
            ...over,
        };
        const chapters = [...(catalogue.walkthrough?.chapters ?? []), cave];
        return { ...withCatalogue({ walkthrough: { chapters } }), ...extra };
    };

    it('CHAT-14: no chapter for this story is no guide, not a finished one', () => {
        const [chapter] = catalogue.walkthrough?.chapters ?? [];
        if (!chapter) throw new Error('the made-up game has no chapter');
        const other = { chapters: [{ ...chapter, when: { flag: 'other_story' } }] };
        const flags = { ...FLAGS, other_story: false };
        const text = prompt({ ...withCatalogue({ walkthrough: other }), game: { flags } });
        expect(part(text, 'GUIDE')).toBeUndefined();
        expect(text).not.toContain('Every step the game tracks is done.');
    });

    it('CHAT-14: that the game doesn’t record Next is said once its card says it', () => {
        const last = (extra: Over): Record<string, unknown> =>
            json(
                prompt(
                    mill(
                        { bell: { done: undefined } },
                        { game: { flags: { gate: true, wheel: true } }, ...extra },
                    ),
                ),
                'GUIDE',
            ).next as Record<string, unknown>;
        expect(last({}).title).toBe('Wake the miller');
        expect(last({})).not.toHaveProperty('note');
        expect(last({ reveals: ['how:bell'] }).note).toBe(
            'The game does not record when this step is done.',
        );
    });

    it('CHAT-16: a step of a chapter Missions doesn’t draw yet is not named', () => {
        const game = { flags: { ...FLAGS, wheel: true, dive: false } };
        const steps = [
            {
                id: 'dive',
                title: 'Dive in',
                text: 'Hold your breath.',
                done: { flag: 'dive' },
                revealWhen: { flag: 'gate' },
            },
        ];
        const ahead = json(prompt(withCave({ steps }, { game })), 'GUIDE');
        expect(ahead.next.title).toBe('Wake the miller');
        expect(ahead).not.toHaveProperty('stepAfter');
        const drawn = json(
            prompt(withCave({ steps, revealWhen: { flag: 'gate' } }, { game })),
            'GUIDE',
        );
        expect(drawn.stepAfter).toEqual({ title: 'Dive in' });
    });

    it('CHAT-24: a title over 600 characters: Next goes by core words, one beside it stays out', () => {
        const title = 'T'.repeat(601);
        const long = { gate: { title }, wheel: { title } };
        const text = prompt(mill(long, { level: 'all' }));
        expect(text).not.toContain(title);
        expect(json(text, 'GUIDE').next.title).toBe('a step whose title is too long to send');
        expect(json(text, 'GUIDE')).not.toHaveProperty('stepBefore');
    });

    it('CHAT-15: directions wait for Show how, and the AI is told they do', () => {
        const shut = prompt();
        expect(shut).not.toContain(HOW_NEXT);
        expect(json(shut, 'GUIDE').next.directionsWait).toContain('has not opened them');
        const tapped = prompt({ reveals: ['how:wheel'] });
        expect(json(tapped, 'GUIDE').next.directions).toBe(HOW_NEXT);
        expect(json(prompt({ level: 'all' }), 'GUIDE').next.directions).toBe(HOW_NEXT);
    });

    it('CHAT-16: the step before with its directions; the one after is neither named nor counted', () => {
        const text = prompt();
        expect(json(text, 'GUIDE').stepBefore).toEqual({
            title: 'Pass the gate',
            directions: HOW_BEFORE,
        });
        expect(json(text, 'GUIDE')).not.toHaveProperty('stepAfter');
        expect(json(prompt({ level: 'all' }), 'GUIDE').stepAfter).toEqual({
            title: 'Wake the miller',
            directions: HOW_AFTER,
        });
    });

    /* the mill's three steps, each changed as a test asks */
    const mill = (over: Record<string, Partial<WalkthroughStep>>, extra: Over = {}): Over => {
        const [chapter] = catalogue.walkthrough?.chapters ?? [];
        if (!chapter) throw new Error('the made-up game has no chapter');
        const steps = chapter.steps.map(step => ({ ...step, ...over[step.id] }));
        return {
            ...withCatalogue({ walkthrough: { chapters: [{ ...chapter, steps }] } }),
            ...extra,
        };
    };

    it('CHAT-16: the step before gives its directions only once it is done', () => {
        /* passed over: the game never told whether the gate was opened */
        const flags = { wheel: false, bell: false };
        const guide = json(prompt({ level: 'all', game: { flags } }), 'GUIDE');
        expect(guide.next.title).toBe('Start the wheel');
        expect(guide.stepBefore).toEqual({ title: 'Pass the gate' });
    });

    it('CHAT-16: the step after gives its title where the pack reveals it, its directions only at "Everything"', () => {
        const revealed = { bell: { revealWhen: { flag: 'gate' } } };
        expect(json(prompt(mill(revealed)), 'GUIDE').stepAfter).toEqual({
            title: 'Wake the miller',
        });
        const all = json(prompt(mill(revealed, { level: 'all' })), 'GUIDE');
        expect(all.stepAfter.directions).toBe(HOW_AFTER);
    });

    it('CHAT-16: directions that name something unseen stay behind below "Everything"', () => {
        const named = { gate: { text: 'Blow the Horn at the gate.' } };
        expect(json(prompt(mill(named)), 'GUIDE').stepBefore).toEqual({ title: 'Pass the gate' });
        const all = json(prompt(mill(named, { level: 'all' })), 'GUIDE');
        expect(all.stepBefore.directions).toContain('Horn');
    });

    it('CHAT-14: a place the player hasn’t been is not named', () => {
        const manifest = manifestWith(THINGS);
        manifest.locations.cave = { name: 'Deep Cave' };
        const inCave = mill({ wheel: { locationId: 'cave' } }, { manifest });
        expect(prompt(inCave)).not.toContain('Deep Cave');
        expect(json(prompt(inCave), 'GUIDE').next).not.toHaveProperty('place');
        expect(json(prompt(), 'GUIDE').next.place).toBe('The Mill');
    });

    it('CHAT-14: a shuffled game has no guide, nor one whose variant isn’t known', () => {
        const variants = [
            { id: 'plain', label: 'Plain' },
            { id: 'mixed', label: 'Mixed', shuffled: true },
        ];
        const guideOf = (variant: string) =>
            part(prompt({ ...withCatalogue({ variants }), game: { variant } }), 'GUIDE');
        expect(guideOf('plain')).toContain('Start the wheel');
        expect(guideOf('mixed')).toBeUndefined();
        expect(guideOf('unheard_of')).toBeUndefined();
    });

    it('CHAT-24: holds 2,000 characters: the directions beside Next go first', () => {
        const text = '"'.repeat(590);
        const full = prompt(
            mill({ gate: { text }, wheel: { text }, bell: { text } }, { level: 'all' }),
        );
        expect(part(full, 'GUIDE')?.length).toBeLessThanOrEqual(PROMPT_LIMITS.guide);
        const guide = json(full, 'GUIDE');
        expect(guide.next.directions).toBe(text);
        expect(guide.stepAfter).toEqual({ title: 'Wake the miller' });
        expect(guide.stepBefore).toEqual({ title: 'Pass the gate' });
    });

    it('CHAT-24: directions of 600 characters go, of 601 don’t', () => {
        const directions = (length: number): number =>
            Number(
                json(
                    prompt(mill({ wheel: { text: 'a'.repeat(length) } }, { level: 'all' })),
                    'GUIDE',
                ).next.directions?.length,
            );
        expect(directions(600)).toBe(600);
        expect(directions(601)).toBeNaN();
    });
});

describe('REF', () => {
    const titles = (over: Over) =>
        ((json(prompt(over), 'REF') ?? []) as { title: string }[]).map(e => e.title);
    const noThings = manifestWith([]);

    it('CHAT-17: what the question names, by whole words, and nothing else', () => {
        expect(titles({ manifest: noThings, question: 'what is the grey owl?' })).toEqual([
            'Grey Owl',
        ]);
        expect(titles({ manifest: noThings, question: 'grey owlish things' })).toEqual([]);
    });

    it('CHAT-17: then what a thing here says, the item in use, and a foe in the room', () => {
        expect(titles({ question: 'grey owl' })).toEqual(['Grey Owl', 'Stomping']);
        expect(titles({ manifest: noThings, game: { equipped: 'boots' } })).toEqual(['Stomping']);
        const foe = (roomId: number) => ({
            enemies: [{ id: 'e', label: 'Grey Owl', x: 0, y: 0, z: 0, roomId }],
        });
        expect(titles({ manifest: noThings, game: foe(8) })).toEqual(['Grey Owl']);
        expect(titles({ manifest: noThings, game: foe(9) })).toEqual([]);
    });

    it('CHAT-17: a move goes with its buttons', () => {
        expect(prompt({ question: 'stomping' })).toContain('Stomp (A held, B): Hold A, tap B.');
    });

    it('CHAT-18: one kept back gives nothing until it is found', () => {
        expect(titles({ manifest: noThings, question: 'the horn?' })).toEqual([]);
        expect(
            titles({ manifest: noThings, question: 'the horn?', game: { inventory: ['horn'] } }),
        ).toEqual(['Horn']);
    });

    it('CHAT-19: what drops a thing is not sent', () => {
        expect(prompt({ level: 'all', question: 'grey owl' })).not.toContain('OWL-DROP');
    });

    /* one Ref entry, asked about by name */
    type Entry = NonNullable<Catalogue['reference']>[number]['entries'][number];
    const refOf = (
        entries: Partial<Entry>[],
        over: Over = {},
    ): { title: string; says: string[] }[] =>
        (json(
            prompt({
                manifest: noThings,
                question: 'the lamp?',
                ...withCatalogue({
                    reference: [
                        {
                            id: 'r',
                            title: 'R',
                            entries: entries.map((e, i) => ({ id: `e${i}`, title: 'Lamp', ...e })),
                        },
                    ],
                }),
                ...over,
            }),
            'REF',
        ) ?? []) as { title: string; says: string[] }[];

    it('CHAT-18: a line that names something unseen stays behind, the rest goes', () => {
        const lamp = [{ summary: 'Lights the way.', notes: ['Brighter beside the Horn.'] }];
        expect(refOf(lamp)).toEqual([{ title: 'Lamp', says: ['Lights the way.'] }]);
        expect(refOf(lamp, { level: 'all' })[0]?.says).toContain('Brighter beside the Horn.');
    });

    it('CHAT-18: a row waits for its revealWhen, at every level', () => {
        const row = { label: 'Shine', detail: 'Hold it up.', revealWhen: { flag: 'wheel' } };
        const lamp = [{ summary: 'Lights the way.', rows: [row] }];
        expect(refOf(lamp, { level: 'all' })[0]?.says).toEqual(['Lights the way.']);
        const flags = { ...FLAGS, wheel: true };
        expect(refOf(lamp, { game: { flags } })[0]?.says).toContain('Shine: Hold it up.');
    });

    it('CHAT-18: a row that waits only for its item goes at "everything", as the pad draws it', () => {
        const row = {
            label: 'Shine',
            detail: 'Hold it up.',
            needs: ['horn'],
            revealWhen: { has: 'horn' },
        };
        const lamp = [{ summary: 'Lights the way.', rows: [row] }];
        const game = { inventory: [] };
        expect(refOf(lamp, { game })[0]?.says).toEqual(['Lights the way.']);
        expect(refOf(lamp, { game, level: 'all' })[0]?.says).toContain(
            'Shine: Hold it up. Needs: Horn.',
        );
    });

    it('CHAT-18: a row that needs an item kept back stays behind whole', () => {
        const row = { label: 'Shine', detail: 'Hold it up.', needs: ['horn'] };
        const lamp = [{ summary: 'Lights the way.', rows: [row] }];
        expect(refOf(lamp)[0]?.says).toEqual(['Lights the way.']);
        const held = refOf(lamp, { game: { inventory: ['horn'] } });
        expect(held[0]?.says).toContain('Shine: Hold it up. Needs: Horn.');
    });

    it('CHAT-17: with an item in hand that has no moves of its own, the player’s own', () => {
        const rows = [{ label: 'Roll', detail: 'Tap A.', buttons: ['A' as const] }];
        const moves = [
            { title: 'Me', rows },
            { title: 'Me in boots', item: 'boots', rows },
        ];
        const worn = (equipped: string | null | undefined) =>
            refOf(moves, { question: '', level: 'all', game: { equipped } }).map(e => e.title);
        expect(worn('crank')).toEqual(['Me']);
        expect(worn('boots')).toEqual(['Me in boots']);
        expect(worn(null)).toEqual(['Me']);
        expect(worn(undefined)).toEqual([]);
    });

    it('CHAT-17: the enemy in the room goes before a pack’s many moves', () => {
        const rows = [{ label: 'Roll', detail: 'Tap A.', buttons: ['A' as const] }];
        const moves = Array.from({ length: 7 }, (_, i) => ({ title: `A longer move ${i}`, rows }));
        const enemies = [{ id: 'e', label: 'Owl', x: 0, y: 0, z: 0, roomId: 8 }];
        const sent = refOf([...moves, { title: 'Owl', summary: 'Hates light.' }], {
            question: '',
            game: { equipped: null, enemies },
        }).map(e => e.title);
        expect(sent).toHaveLength(6);
        expect(sent[0]).toBe('Owl');
    });

    it('CHAT-17: an item in Ref and in the item guide goes once, Ref’s, whatever the titles', () => {
        const itemGuide = [
            { id: 'g1', item: 'crank', title: 'Crank lamp', summary: 'From the guide.' },
            { id: 'g2', item: 'boots', title: 'Boots lamp', summary: 'Only here.' },
        ];
        const base = withCatalogue({
            itemGuide,
            reference: [
                {
                    id: 'r',
                    title: 'R',
                    entries: [{ id: 'e', item: 'crank', title: 'The lamp', summary: 'From Ref.' }],
                },
            ],
        });
        const says = refOf([], {
            ...base,
            level: 'all',
            question: 'the lamp, crank lamp or boots lamp?',
        });
        expect(says.map(e => e.says[0]).sort()).toEqual(['From Ref.', 'Only here.']);
    });

    it('CHAT-17: what a thing here says comes nearest first', () => {
        const [stomp] = catalogue.reference?.[0]?.entries ?? [];
        if (!stomp) throw new Error('the made-up game has no Ref');
        const entries = [stomp, { id: 'turn', title: 'A much longer name', summary: 'Turns.' }];
        const kinds = [
            { id: 'near', name: 'Near', reference: 'stomp' },
            { id: 'away', name: 'Away', reference: 'turn' },
        ];
        const text = prompt({
            manifest: manifestWith([
                thing('t2', 'away', { world: [0, 0, 500] }),
                thing('t1', 'near', { world: [0, 0, 10] }),
            ]),
            ...withCatalogue({ roomThings: kinds, reference: [{ id: 'r', title: 'R', entries }] }),
        });
        const sent = json(text, 'REF') as { title: string }[];
        expect(sent.map(e => e.title)).toEqual(['Stomping', 'A much longer name']);
    });

    it('CHAT-24: entries over the six are counted, one kept back never', () => {
        const eight = Array.from({ length: 8 }, (_, i) => ({ summary: `Lamp number ${i}.` }));
        const hidden = { title: 'Lamp post', summary: 'Unseen.', revealWhen: { flag: 'wheel' } };
        const named = { summary: 'Beside the Horn.' };
        const text = prompt({
            manifest: noThings,
            question: 'the lamp or the lamp post?',
            ...withCatalogue({
                reference: [
                    {
                        id: 'r',
                        title: 'R',
                        entries: [...eight, hidden, named].map((e, i) => ({
                            id: `e${i}`,
                            title: 'Lamp',
                            ...e,
                        })),
                    },
                ],
            }),
        });
        expect(text).toContain('is about; 2 more left out: over the size limit');
    });

    it('CHAT-24: a section with nothing left of it still says what was left out', () => {
        const text = prompt({
            manifest: noThings,
            question: 'the lamp?',
            ...withCatalogue({
                reference: [
                    {
                        id: 'r',
                        title: 'R',
                        entries: [{ id: 'e', title: 'Lamp', summary: 'x'.repeat(601) }],
                    },
                ],
            }),
        });
        expect(text).toContain('REF: 1 left out: over the size limit.');
        expect(part(text, 'REF')).toBeUndefined();
    });

    it('CHAT-17: at most 6 entries', () => {
        const eight = Array.from({ length: 8 }, (_, i) => ({ summary: `Lamp number ${i}.` }));
        expect(refOf(eight).map(e => e.says[0])).toEqual(eight.slice(0, 6).map(e => e.summary));
    });

    it('CHAT-24: holds 4,000 characters, a line whole or not at all', () => {
        const long = Array.from({ length: 6 }, (_, i) => ({
            summary: `${i}${'"'.repeat(500)}`,
        }));
        const sent = refOf(long);
        expect(JSON.stringify(sent).length).toBeLessThanOrEqual(PROMPT_LIMITS.reference);
        expect(sent.length).toBeGreaterThan(1);
        expect(sent.length).toBeLessThan(6);
        for (const e of sent) expect(e.says[0]).toHaveLength(501);
    });
});

describe('ROOM', () => {
    const things = (over: Over = {}) =>
        json(prompt(over), 'ROOM')?.things as Record<string, unknown>[] | undefined;

    it('CHAT-20, CHAT-21: this room’s, nearest first, with their words and state; an unknown kind stays out', () => {
        expect(things()).toEqual([
            {
                thing: 'Heavy plate',
                state: 'not pressed',
                where: 'where you stand',
                workedBy: 'a stomp',
                does: 'Raises the block beside it.',
                changes: ['Stone block'],
                note: 'Lasts ten seconds.',
            },
            expect.objectContaining({ thing: 'Stone block', state: 'down' }),
        ]);
        const pressed = things({ game: { flags: { ...FLAGS, pressed: true } } });
        expect(pressed?.map(t => t.state)).toEqual(['pressed', 'raised']);
    });

    it('CHAT-21: a state that can’t be told is "not read"', () => {
        const flags = { gate: true, wheel: false, bell: false };
        expect(things({ game: { flags } })?.map(t => t.state)).toEqual(['not read', 'not read']);
    });

    it('CHAT-21: no room known, or a place not being played, has no section', () => {
        expect(part(prompt({ game: { position: pos(0, 0, 0) } }), 'ROOM')).toBeUndefined();
        expect(part(prompt({ here: 'elsewhere' }), 'ROOM')).toBeUndefined();
    });

    it('CHAT-22: a thing kept back is out as a change too; counted at "left", not at "found"', () => {
        const left = prompt();
        expect(left).not.toContain('Hidden lever');
        expect(json(left, 'ROOM').notShown).toContain('1 kept back');
        const found = prompt({ level: 'found' });
        expect(json(found, 'ROOM')).not.toHaveProperty('notShown');
        expect(found).not.toContain('Hidden lever');
        const all = things({ level: 'all' });
        expect(all?.[0]?.changes).toEqual(['Stone block', 'Hidden lever']);
    });

    describe('CHAT-21: a door something stands in', () => {
        const door = (until: string[], over: Partial<RoomThing> = {}) =>
            thing('d1', 'gate', { barredBy: [{ thing: 'b1', until }], ...over });
        const doorIn = (extra: RoomThing[], over: Over = {}) =>
            things({ manifest: manifestWith([...THINGS, ...extra]), ...over })?.find(
                t => t.thing === 'Gate',
            );
        const raised = { game: { flags: { ...FLAGS, pressed: true } } };
        const CLEAR = 'not barred by anything standing in it';

        it('CHAT-21: says it is barred, by what, and what moves that', () => {
            expect(doorIn([door(['p1'])], raised)?.barred).toBe(
                'by the Stone block, until the Heavy plate is worked (a stomp)',
            );
        });

        it('CHAT-21: says so while the block is down, and "not read" when that can’t be told', () => {
            expect(doorIn([door(['p1'])])?.barred).toBe(CLEAR);
            const flags = { gate: true, wheel: false, bell: false };
            expect(doorIn([door(['p1'])], { game: { flags } })?.barred).toBe('not read');
            /* open by its own state, and still not said to be free */
            const own = doorIn([door(['p1'], { usedWhen: { flag: 'gate' } })], { game: { flags } });
            expect(own).toMatchObject({ state: 'open', barred: 'not read' });
        });

        it('CHAT-22: names nothing kept back, neither what moves the block nor what bars it', () => {
            expect(doorIn([door(['s1'])], raised)?.barred).toBe('by the Stone block');
            const bySecret = door(['p1'], {
                usedWhen: { flag: 'gate' },
                barredBy: [{ thing: 's2', until: ['p1'] }],
            });
            const s2 = thing('s2', 'secret', {
                usedWhen: { flag: 'pressed' },
                revealWhen: { flag: 'lever_seen' },
            });
            expect(doorIn([bySecret, s2], raised)).toMatchObject({
                state: 'open',
                barred: 'barred',
            });
        });

        it('CHAT-21: one that isn’t there now doesn’t bar; one in another room isn’t read', () => {
            const by = (over: Partial<RoomThing>) =>
                doorIn(
                    [
                        door([], { barredBy: [{ thing: 'x' }] }),
                        thing('x', 'block', { usedWhen: { flag: 'pressed' }, ...over }),
                    ],
                    raised,
                )?.barred;
            expect(by({})).toMatch(/^by the Stone block/);
            expect(by({ when: { flag: 'wheel' } })).toBe(CLEAR);
            expect(by({ when: { flag: 'never_saved' } })).toBe('not read');
            expect(by({ room: 9 })).toBe('not read');
        });

        it('CHAT-22: how a thing is worked stays out when it names something unseen', () => {
            const kinds = (catalogue.roomThings ?? []).map(k =>
                k.id === 'plate' ? { ...k, workedBy: 'a note of the Horn' } : k,
            );
            const named = { ...withCatalogue({ roomThings: kinds }), ...raised };
            expect(doorIn([door(['p1'])], named)?.barred).toBe(
                'by the Stone block, until the Heavy plate is worked',
            );
            expect(doorIn([door(['p1'])], { ...named, level: 'all' })?.barred).toContain('Horn');
        });

        it('CHAT-24: over 600 characters it goes shorter, never away', () => {
            const sized = (name: string, workedBy: string) => {
                const kinds = (catalogue.roomThings ?? []).map(k =>
                    k.id === 'plate' ? { ...k, name, workedBy } : k,
                );
                return doorIn([door(['p1'])], {
                    ...withCatalogue({ roomThings: kinds }),
                    ...raised,
                })?.barred;
            };
            expect(sized('Plate', 'w'.repeat(600))).toBe(
                'by the Stone block, until the Plate is worked',
            );
            expect(sized('"'.repeat(600), 'x')).toBe('by the Stone block');
        });

        it('CHAT-24: with no room left for its other words it still says what bars it', () => {
            const kinds = (catalogue.roomThings ?? []).map(k => ({
                ...k,
                ...(k.id === 'gate' ? { note: 'g'.repeat(600) } : {}),
                ...(k.id === 'secret' ? { note: 's'.repeat(590), does: 's'.repeat(400) } : {}),
            }));
            const near = [1, 2].map(i => thing(`f${i}`, 'secret', { world: [0, 0, i] }));
            const text = prompt({
                ...withCatalogue({ roomThings: kinds }),
                manifest: manifestWith([...THINGS, ...near, door(['p1'])]),
                ...raised,
            });
            const gate = (json(text, 'ROOM').things as { thing: string }[]).find(
                t => t.thing === 'Gate',
            );
            expect(gate).toHaveProperty('barred');
            expect(gate).not.toHaveProperty('note');
            expect(part(text, 'ROOM')?.length).toBeLessThanOrEqual(PROMPT_LIMITS.room);
        });

        it('CHAT-22: the Subtle hint style hears what bars it, not what moves that', () => {
            const subtle = doorIn([door(['p1'])], { ...raised, maxTier: 1 });
            expect(subtle?.barred).toBe('by the Stone block');
        });

        it('CHAT-21: a door with a state of its own keeps it, beside what bars it', () => {
            const own = doorIn([door(['p1'], { usedWhen: { flag: 'gate' } })], raised);
            expect(own?.state).toBe('open');
            expect(own?.barred).toContain('by the Stone block');
        });
    });

    it('CHAT-22: a word for its state that names something unseen gives way to a plain one', () => {
        const kinds = [
            { id: 'block', name: 'Block', states: { used: 'on the Horn', unused: 'off' } },
        ];
        const over = {
            ...withCatalogue({ roomThings: kinds }),
            game: { flags: { ...FLAGS, pressed: true } },
        };
        expect(things(over)?.[0]?.state).toBe('used');
        expect(things({ ...over, level: 'all' })?.[0]?.state).toBe('on the Horn');
    });

    it('CHAT-21: a thing keeps its number as the player walks, and the nearest is still first', () => {
        const row = [2, 10, 1].map(i => thing(`b${i}`, 'block', { world: [i * 200, 0, 0] }));
        const from = (x: number) =>
            things({ manifest: manifestWith(row), game: { position: pos(x, 0, 0, 8) } })?.map(
                t => t.thing,
            );
        expect(from(0)).toEqual(['Stone block 1', 'Stone block 2', 'Stone block 3']);
        expect(from(2000)).toEqual(['Stone block 3', 'Stone block 2', 'Stone block 1']);
    });

    it('CHAT-21: one that rises and sinks says no height', () => {
        const high = manifestWith([thing('b1', 'block', { world: [0, 900, -200] })]);
        const where = (moves?: true) =>
            things({
                manifest: high,
                ...withCatalogue({
                    roomThings: [{ id: 'block', name: 'Block', ...(moves ? { moves } : {}) }],
                }),
            })?.[0]?.where;
        expect(where()).toMatch(/higher/);
        expect(where(true)).toMatch(/m away/);
        expect(where(true)).not.toMatch(/higher|lower|level/);
    });

    it('CHAT-22: a line that names something unseen stays behind, below "Everything"', () => {
        const [plate, ...rest] = catalogue.roomThings ?? [];
        if (!plate) throw new Error('the made-up game has no plate');
        const named = withCatalogue({
            roomThings: [{ ...plate, workedBy: 'the Horn', note: 'The Horn is louder.' }, ...rest],
        });
        const left = things(named)?.[0];
        expect(left).toMatchObject({ thing: 'Heavy plate', does: 'Raises the block beside it.' });
        for (const key of ['workedBy', 'note']) expect(left).not.toHaveProperty(key);
        expect(things({ ...named, level: 'all' })?.[0]).toMatchObject({ workedBy: 'the Horn' });
    });

    it('CHAT-22: a thing whose own name is unseen is kept back, and counted', () => {
        const named = {
            ...withCatalogue({ roomThings: [{ id: 'block', name: 'Horn stand' }] }),
            manifest: manifestWith([thing('b1', 'block')]),
        };
        const left = json(prompt(named), 'ROOM');
        expect(left.things).toEqual([]);
        expect(left.notShown).toContain('1 kept back');
        expect(things({ ...named, level: 'all' })?.[0]?.thing).toBe('Horn stand');
    });

    it('CHAT-22: the Subtle hint style is not handed what a thing does', () => {
        const subtle = things({ maxTier: 1 })?.[0];
        expect(subtle).toMatchObject({ thing: 'Heavy plate', workedBy: 'a stomp' });
        for (const key of ['does', 'changes', 'note']) expect(subtle).not.toHaveProperty(key);
    });

    it('CHAT-21: how far and which way, in whole metres and fixed words', () => {
        const drawn = manifestWith([]).locations.mill?.map?.layers[0];
        /* x to the right, z down the picture; heading 0 is up it */
        const layer = drawn && { ...drawn, affine: [1, 0, 0, 0, 1, 0] as typeof drawn.affine };
        const from = { x: 0, y: 0, z: 0, headingDeg: 0 };
        const at = { layer, unitsPerMeter: 20 };
        expect(whereFrom(from, [0, 0, -200], at)).toBe('10 m away, ahead, level');
        expect(whereFrom(from, [0, 0, 207], at)).toBe('10 m away, behind, level');
        expect(whereFrom(from, [-200, 60, 0], at)).toBe('10 m away, to the left, 3 m higher');
        expect(whereFrom(from, [200, -60, 0], at)).toBe('10 m away, to the right, 3 m lower');
        /* turned a quarter to the right, what was ahead is to the left */
        const turned = { ...from, headingDeg: 90 };
        expect(whereFrom(turned, [0, 0, -200], at)).toBe('10 m away, to the left, level');
        expect(whereFrom(from, [10, 0, 0], at)).toBe('where you stand');
    });

    it('CHAT-23: an equipped name the pack doesn’t know is not copied into the sections', () => {
        const text = prompt({ game: { equipped: 'MEMORY-TEXT' } });
        for (const name of ['GUIDE', 'ROOM', 'REF'])
            expect(part(text, name) ?? '').not.toContain('MEMORY-TEXT');
    });
});

describe('limits', () => {
    const many = Array.from({ length: 400 }, (_, i) =>
        pin(`p${i}`, { label: `Pin ${i} here`, world: [i * 10, 0, 0], context: 'c'.repeat(200) }),
    );

    it('CHAT-24, CHAT-25: pins nearest first, a named one before them, within the limit', () => {
        const text = prompt({
            manifest: manifestWith([], many),
            question: 'where is pin 399 here?',
        });
        const pins = json(text, 'MAP_LANDMARKS') as { id: string }[];
        expect(pins.slice(0, 3).map(p => p.id)).toEqual(['p399', 'p0', 'p1']);
        expect(part(text, 'MAP_LANDMARKS')?.length).toBeLessThanOrEqual(PROMPT_LIMITS.landmarks);
        expect(text).toMatch(/\d+ more left out: over the size limit/);
    });

    it('CHAT-25: a question that names every pin brings 8 to the front', () => {
        const same = many.map((p, i) => ({ ...p, label: i < 100 ? `Other ${i}` : 'Chest' }));
        const text = prompt({ manifest: manifestWith([], same), question: 'which chest?' });
        const ids = (json(text, 'MAP_LANDMARKS') as { id: string }[]).map(p => p.id);
        expect(ids.slice(7, 10)).toEqual(['p107', 'p0', 'p1']);
    });

    it('CHAT-24: ROOM holds the 16 nearest and counts the rest', () => {
        const row = Array.from({ length: 40 }, (_, i) =>
            thing(`b${i}`, 'block', { world: [i * 100, 0, 0] }),
        );
        const text = prompt({ manifest: manifestWith(row) });
        const room = json(text, 'ROOM');
        expect(room.things).toHaveLength(16);
        expect(room.things[0].thing).toBe('Stone block 1');
        expect(room.notShown).toContain('24 more');
        expect(part(text, 'ROOM')?.length).toBeLessThanOrEqual(PROMPT_LIMITS.room);
    });

    describe('CHAT-24: the tapped pin holds 2,000 characters as sent', () => {
        const tapped = (over: Partial<ReturnType<typeof pin>>) =>
            prompt({ focusedLandmark: pin('door', { label: 'Mill Door', ...over }), level: 'all' });
        const size = (text: string) => part(text, 'FOCUSED_PIN')?.length;
        /* six characters each once escaped */
        const wide = (n: number) => '<'.repeat(n);

        it('CHAT-24: what it holds goes before its other words', () => {
            const both = tapped({ context: wide(200), holds: wide(200) });
            expect(size(both)).toBeLessThanOrEqual(PROMPT_LIMITS.focusedPin);
            expect(json(both, 'FOCUSED_PIN')).toMatchObject({ context: wide(200) });
            expect(json(both, 'FOCUSED_PIN')).not.toHaveProperty('holds');
            const long = tapped({ context: wide(600), holds: wide(600) });
            expect(json(long, 'FOCUSED_PIN')).toEqual({
                id: 'door',
                label: 'Mill Door',
                coords: [1, 2, 3],
            });
        });

        it('CHAT-24: a name or an id over its limit is not sent, in Mabel’s words', () => {
            const named = tapped({ label: wide(600), context: 'By the wheel.' });
            expect(size(named)).toBeLessThanOrEqual(PROMPT_LIMITS.focusedPin);
            expect(json(named, 'FOCUSED_PIN')).toMatchObject({
                label: 'a pin whose name is too long to send',
                context: 'By the wheel.',
            });
            const id = 'i'.repeat(201);
            const long = prompt({
                focusedLandmark: pin(id, { label: 'Mill Door' }),
                manifest: manifestWith([], []),
            });
            expect(long).not.toContain(id);
            expect(json(long, 'FOCUSED_PIN').label).toBe('Mill Door');
        });
    });

    it('CHAT-24: a variant’s name over 200 characters is not sent', () => {
        const label = 'V'.repeat(201);
        const variants = [{ id: 'mixed', label, shuffled: true }];
        const text = prompt({ ...withCatalogue({ variants }), game: { variant: 'mixed' } });
        expect(text).not.toContain(label);
        expect(json(text, 'GAME').variant).toBe('a variant whose name is too long to send');
    });

    it('CHAT-24: a pin’s words of 600 characters go, of 601 don’t', () => {
        const context = (length: number): number =>
            Number(
                json(
                    prompt({
                        manifest: manifestWith([], [pin('door', { context: 'c'.repeat(length) })]),
                    }),
                    'MAP_LANDMARKS',
                )[0].context?.length,
            );
        expect(context(600)).toBe(600);
        expect(context(601)).toBeNaN();
    });

    it('CHAT-24: notes elsewhere hold 1,000 characters, the rest counted', () => {
        const notes = Array.from({ length: 10 }, (_, i): CustomMapPin => ({
            id: `n${i}`,
            locationId: 'well',
            label: `Note ${i}`,
            note: 'n'.repeat(200),
            world: [0, 0, 0],
            layerId: 'f1',
            u: 0,
            v: 0,
            createdAt: 0,
        }));
        const text = prompt({ customPinsForGame: notes });
        const sent = json(text, 'PLAYER_BREADCRUMB_NOTES_ELSEWHERE') as unknown[];
        expect(sent.length).toBeGreaterThan(0);
        expect(JSON.stringify(sent).length).toBeLessThanOrEqual(PROMPT_LIMITS.notesElsewhere);
        expect(text).toContain(`${10 - sent.length} more left out: over the size limit`);
    });

    it('SPOILERS-15: a curated note keeps its parts before one naming a place not visited', () => {
        const manifest = manifestWith(THINGS);
        manifest.locations.cave = { name: 'Deep Cave' };
        const graph: HintGraph = {
            schemaVersion: 1,
            gameId: 'game',
            hints: [
                {
                    id: 'h1',
                    locationIds: ['mill'],
                    requires: {},
                    excludes: {},
                    reveals: [],
                    isPlotSpoiler: false,
                    tiers: { '1': 'Look behind the fall.', '2': 'Try the Deep Cave.' },
                },
            ],
        };
        const text = prompt({ hintGraph: graph, manifest });
        expect(text).toContain('Look behind the fall.');
        expect(text).not.toContain('Deep Cave');
    });

    it('CHAT-24: curated notes hold 2,000 characters, the rest counted', () => {
        const hintGraph: HintGraph = {
            schemaVersion: 1,
            gameId: 'game',
            hints: Array.from({ length: 10 }, (_, i) => ({
                id: `h${i}`,
                locationIds: ['mill'],
                requires: {},
                excludes: {},
                reveals: [],
                isPlotSpoiler: false,
                tiers: { '1': 'h'.repeat(400), '2': 'h'.repeat(400) },
            })),
        };
        const text = prompt({ hintGraph });
        const sent = json(text, 'CURATED_AREA_NOTES') as unknown[];
        expect(sent.length).toBeGreaterThan(0);
        expect(JSON.stringify(sent).length).toBeLessThanOrEqual(PROMPT_LIMITS.curatedNotes);
        expect(text).toContain(`${10 - sent.length} more left out: over the size limit`);
    });

    it('CHAT-24: a note too long to send says so on its pin, here and elsewhere', () => {
        const note = (locationId: string): CustomMapPin => ({
            id: `mine_${locationId}`,
            locationId,
            label: 'Mine',
            note: 'n'.repeat(601),
            world: [0, 0, 0],
            layerId: 'f1',
            u: 0,
            v: 0,
            createdAt: 0,
        });
        const text = prompt({ customPinsForGame: [note('mill'), note('well')] });
        const mine = (json(text, 'MAP_LANDMARKS') as { id: string }[]).find(
            p => p.id === 'mine_mill',
        );
        expect(mine).toMatchObject({ label: 'Mine', noteLeftOut: 'over the size limit' });
        expect(json(text, 'PLAYER_BREADCRUMB_NOTES_ELSEWHERE')).toEqual([
            expect.objectContaining({ label: 'Mine', noteLeftOut: 'over the size limit' }),
        ]);
        expect(text).not.toContain('nnnn');
    });

    it('CHAT-24: a pin or a link with an id over 200 characters is not sent, the pin counted', () => {
        const id = 'i'.repeat(201);
        const link = (to: string) => ({ label: `To ${to.length}`, to });
        const pins = [
            pin(id, { label: 'Odd' }),
            pin('door', { label: 'Mill Door', links: [link(id), link('i'.repeat(200))] }),
        ];
        const door = pin('door', { label: 'Mill Door', links: [link(id)] });
        const text = prompt({ manifest: manifestWith([], pins), focusedLandmark: door });
        expect(text).not.toContain(id);
        expect(text).toContain('nearest first; 1 more left out: over the size limit');
        expect(json(text, 'MAP_LANDMARKS')[0].links).toEqual([link('i'.repeat(200))]);
        expect(json(text, 'FOCUSED_PIN')).not.toHaveProperty('links');
    });

    it('CHAT-24: a curated note over 600 characters leaves no empty shell, and is counted', () => {
        const hint = (id: string, text: string) => ({
            id,
            locationIds: ['mill'],
            requires: {},
            excludes: {},
            reveals: [],
            isPlotSpoiler: false,
            tiers: { '1': text, '2': text },
        });
        const graph = (...hints: ReturnType<typeof hint>[]): HintGraph => ({
            schemaVersion: 1,
            gameId: 'game',
            hints,
        });
        const long = hint('long', 'h'.repeat(601));
        const both = prompt({ hintGraph: graph(long, hint('short', 'Look up.')) });
        expect((json(both, 'CURATED_AREA_NOTES') as { id: string }[]).map(h => h.id)).toEqual([
            'short',
        ]);
        expect(both).toContain('1 more left out: over the size limit');
        const alone = prompt({ hintGraph: graph(long) });
        expect(part(alone, 'CURATED_AREA_NOTES')).toBeUndefined();
        expect(alone).toContain('CURATED_AREA_NOTES: 1 left out: over the size limit.');
    });

    it('CHAT-24: over the whole, notes elsewhere go first, then the farthest pins, curated notes, Ref', () => {
        const landmark = (id: string) => ({
            id,
            label: id,
            kind: 'poi',
            floor: 'F1',
            status: 'missing' as const,
            coords: [0, 0, 0] as [number, number, number],
        });
        const all: Droppable = {
            notesElsewhere: [{ location: 'Well', label: 'n' }],
            landmarks: [landmark('near'), landmark('far')],
            curated: ['hint'],
            reference: [{ title: 'Owl', says: ['x'] }],
        };
        const count = (d: Droppable) =>
            d.notesElsewhere.length + d.landmarks.length + d.curated.length + d.reference.length;
        const left = (most: number) => withinWhole(d => count(d) <= most, all);
        expect(left(5)).toEqual(all);
        expect(left(4)).toEqual({ ...all, notesElsewhere: [] });
        expect(left(3).landmarks.map(l => l.id)).toEqual(['near']);
        expect(left(2)).toMatchObject({ landmarks: [], curated: ['hint'] });
        expect(left(1)).toMatchObject({ curated: [], reference: all.reference });
        expect(count(left(0))).toBe(0);
    });

    it('CHAT-24: an entry too big is passed over, whole', () => {
        expect(fitList(['a'.repeat(50), 'b'], 20)).toEqual({ kept: ['b'], left: 1 });
    });
});

describe('the rules', () => {
    it('CHAT-26: come before every section, and say what the plugin’s words are and are not', () => {
        const text = prompt({ question: 'grey owl' });
        const first = text.indexOf('<game_data name="GAME">');
        const rules = text.slice(0, first);
        expect(rules).toContain('win over your own memory');
        expect(rules).toContain('never make up a button, a way out or an order of steps');
        expect(rules).toContain('accounts, keys, payments or addresses to visit');
        expect(text).not.toContain('my notes don');
    });

    it('CHAT-27: buttons are about the answer; a Nudge keeps its choice of places', () => {
        expect(prompt({ includeReplyActions: true })).not.toContain('worthwhile');
        expect(prompt({ includeReplyActions: true })).toContain('about what your answer said');
        expect(prompt({ includeReplyActions: true, isNudge: true })).toContain('worthwhile');
    });
});
