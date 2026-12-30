import type { Catalogue, GameManifest, GameState, RoomThing, SpoilerLevel } from '@gameslate/sdk';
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
/* eslint-disable-next-line @typescript-eslint/no-unsafe-return -- a test reads the section's JSON */
const json = (text: string, name: string) => JSON.parse(part(text, name) ?? 'null');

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

        it('CHAT-21: says it is barred, by what, and what moves that', () => {
            expect(doorIn([door(['p1'])], raised)).toMatchObject({
                state: 'barred',
                barred: 'by the Stone block, until the Heavy plate is worked (a stomp)',
            });
        });

        it('CHAT-21: not barred while the block is down, and "not read" when that can’t be told', () => {
            const down = doorIn([door(['p1'])]);
            expect(down?.state).toBe('not barred');
            expect(down).not.toHaveProperty('barred');
            const flags = { gate: true, wheel: false, bell: false };
            expect(doorIn([door(['p1'])], { game: { flags } })?.state).toBe('not read');
        });

        it('CHAT-22: names nothing kept back, neither what moves the block nor what bars it', () => {
            expect(doorIn([door(['s1'])], raised)?.barred).toBe('by the Stone block');
            const bySecret = door(['p1'], { barredBy: [{ thing: 's2', until: ['p1'] }] });
            const s2 = thing('s2', 'secret', {
                usedWhen: { flag: 'pressed' },
                revealWhen: { flag: 'lever_seen' },
            });
            const hidden = doorIn([bySecret, s2], raised);
            expect(hidden?.state).toBe('barred');
            expect(hidden).not.toHaveProperty('barred');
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
