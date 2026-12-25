import {
    createEvaluationContext,
    entryName,
    evaluate,
    findNextStep,
    namesMatcher,
    resolveNamedConditions,
    type Catalogue,
    type Condition,
    type GameState,
} from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * Steps that name a held-back thing on purpose, by pack: the step's id, and why ("the song it
 * teaches"). What the step hands the player (an item) needs no entry.
 */
const SAID_ON_PURPOSE: Record<string, Record<string, string>> = {};

/*
 * The Next card, the AI's facts and its question all say the next step's title, its own
 * `revealWhen` met or not, so that title may name nothing else the pack still holds back. This
 * plays the whole walkthrough as Next: each step comes up in the state just before it, then its
 * `done` is made true. (`spoilerProblems` leaves out a title that shares the gated thing's reveal,
 * and Next shows that title early: two late bosses of Symphony of the Night, 2026-12-25.) It
 * knows only names the catalogue gates. One gated on a pin or in a file your extractor writes (a
 * boss, an enemy) needs a test of your own, over the same walk.
 */

interface Play {
    state: GameState;
    missions: ReadonlyMap<string, Condition>;
}

/** Every plain condition in the catalogue, wherever it sits. */
function leaves(value: unknown, visit: (key: string, leaf: unknown) => void): void {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, child] of Object.entries(value)) {
        visit(key, child);
        leaves(child, visit);
    }
}

/** A new game: every flag, byte and count the pack asks about is read, and none is set. */
function newGame(cat: Catalogue): GameState {
    const flags: Record<string, boolean> = {};
    const flagSets: Record<string, number[]> = {};
    leaves(cat, (key, leaf) => {
        if (key === 'flag' && typeof leaf === 'string') flags[leaf] = false;
        if (key !== 'bit' && key !== 'byte') return;
        if (typeof leaf !== 'object' || leaf === null || !('set' in leaf && 'index' in leaf))
            return;
        const bytes = (flagSets[String(leaf.set)] ??= []);
        while (bytes.length <= Number(leaf.index)) bytes.push(0);
    });
    return {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'nowhere',
        position: null,
        inventory: [],
        objectives: {},
        flags,
        flagSets,
        counters: Object.fromEntries(cat.counters.map(c => [c.id, 0])),
    };
}

/** Changes the state so that `cond` holds (or, for `want` false, doesn't). */
function make(cond: Condition, want: boolean, play: Play): void {
    const { state } = play;
    const each = (parts: readonly Condition[]) => parts.forEach(c => make(c, want, play));
    const one = (parts: readonly Condition[]) => {
        if (parts[0] && !parts.some(c => evaluate(c, state) === (want ? 'met' : 'unmet')))
            make(parts[0], want, play);
    };
    if ('all' in cond) (want ? each : one)(cond.all);
    else if ('any' in cond) (want ? one : each)(cond.any);
    else if ('not' in cond) make(cond.not, !want, play);
    else if ('has' in cond)
        state.inventory = [
            ...(state.inventory ?? []).filter(i => i !== cond.has),
            ...(want ? [cond.has] : []),
        ];
    else if ('flag' in cond) state.flags[cond.flag] = want;
    else if ('bit' in cond) {
        const bytes = state.flagSets?.[cond.bit.set] ?? [];
        const now = (bytes[cond.bit.index] ?? 0) & ~cond.bit.mask;
        bytes[cond.bit.index] = now | (want ? cond.bit.mask : 0);
    } else if ('byte' in cond) {
        const bytes = state.flagSets?.[cond.byte.set] ?? [];
        bytes[cond.byte.index] = want ? cond.byte.eq : cond.byte.eq ^ 0xff;
    } else if ('counter' in cond) {
        const holds = cond.gte ?? cond.lte ?? 0;
        const fails = cond.gte === undefined ? holds + 1 : holds - 1;
        state.counters = { ...state.counters, [cond.counter]: want ? holds : fails };
    } else if ('mission' in cond) {
        const done = play.missions.get(cond.mission);
        if (done) make(done, want, play);
    } else if ('at' in cond) state.locationId = want ? cond.at : 'nowhere';
    else if ('difficulty' in cond) state.difficulty = want ? cond.difficulty : 'other';
    else if ('variant' in cond) state.variant = want ? cond.variant : 'other';
    else throw new Error(`next-step.test.ts can't make ${JSON.stringify(cond)}`);
}

interface Gated {
    id: string;
    name: string;
    reveal: Condition;
    /** the item it is, which a step may hand the player */
    item?: string | undefined;
}

/** Every name with a `revealWhen` of its own. */
function gatedNames(cat: Catalogue): Gated[] {
    const of = (id: string, name: string, reveal: Condition | undefined, item?: string): Gated[] =>
        reveal ? [{ id, name, reveal, item }] : [];
    const entries = [...cat.reference.flatMap(s => s.entries), ...(cat.itemGuide ?? [])];
    return [
        ...cat.items.flatMap(i => of(`item ${i.id}`, i.label, i.revealWhen, i.id)),
        ...cat.missions.flatMap(m => of(`mission ${m.id}`, m.title, m.revealWhen)),
        ...entries.flatMap(e => of(`reference ${e.id}`, entryName(e.title), e.revealWhen, e.item)),
        ...cat.collectibles
            .filter(s => s.namesSafe !== true)
            .flatMap(s =>
                (s.entries ?? []).flatMap(e => of(`row ${s.id}/${e.id}`, e.name, e.revealWhen)),
            ),
    ];
}

/** The steps in the order Next shows them, and each held-back thing a step's title names. */
function playAsNext(input: Catalogue): { seen: string[]; told: string[] } {
    const cat = resolveNamedConditions(input);
    const seen: string[] = [];
    const told: string[] = [];
    const state = newGame(cat);
    const play: Play = { state, missions: new Map(cat.missions.map(m => [m.id, m.done])) };
    const gated = gatedNames(cat);
    const nextNow = () =>
        cat.walkthrough &&
        findNextStep(cat.walkthrough, state, createEvaluationContext(cat, state));
    for (let next = nextNow(); next; next = nextNow()) {
        const { chapter, step } = next;
        if (seen.includes(step.id))
            throw new Error(`step ${step.id} stays next: its done can't hold`);
        seen.push(step.id);
        state.locationId = step.locationId ?? chapter.locationId ?? 'nowhere';
        const ctx = createEvaluationContext(cat, state);
        const named = gated.filter(
            g => namesMatcher([g.name])(step.title) && evaluate(g.reveal, state, ctx) !== 'met',
        );
        if (step.done) make(step.done, true, play);
        for (const g of named)
            if (g.item === undefined || !state.inventory?.includes(g.item))
                told.push(`${step.id}: "${step.title}" names ${g.id}`);
        /* a last fight the game never saves: nothing comes up after it */
        if (!step.done) break;
    }
    return { seen, told };
}

describe('playing a walkthrough as Next', () => {
    const [first] = plugin.packs;
    if (!first) throw new Error('the plugin has no pack');
    const met = { flag: 'met_warden' };
    const play = (title: string, done: Condition) =>
        playAsNext({
            ...first.catalogue,
            items: [{ id: 'lantern', label: 'Old Lantern', revealWhen: { flag: 'cave_seen' } }],
            missions: [],
            reference: [
                {
                    id: 'people',
                    title: 'People',
                    entries: [{ id: 'warden', title: 'Orrin, the warden', revealWhen: met }],
                },
            ],
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'The cave',
                        steps: [
                            { id: 'enter', title: 'Go in', text: 'Go in.', done: { flag: 'in' } },
                            { id: 'then', title, text: 'Do it.', done },
                        ],
                    },
                ],
            },
        });

    it.each<[string, Condition, string[]]>([
        /* met by the very step that names him: still too early, as Next shows it before */
        ['Find Orrin', met, ['then: "Find Orrin" names reference warden']],
        ['Find the cell', met, []],
        ['Take the Old Lantern', { has: 'lantern' }, []],
        [
            'Light the Old Lantern',
            { flag: 'lit' },
            ['then: "Light the Old Lantern" names item lantern'],
        ],
        [
            'Meet Orrin again',
            { all: [met, { flag: 'in' }] },
            ['then: "Meet Orrin again" names reference warden'],
        ],
    ])('%s', (title, done, told) => {
        expect(play(title, done)).toEqual({ seen: ['enter', 'then'], told });
    });

    it('refuses a step nothing can finish', () => {
        expect(() => play('Wait', { all: [{ flag: 'x' }, { not: { flag: 'x' } }] })).toThrow(
            /then stays next/,
        );
    });
});

it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    '%s: what is next names nothing the pack still holds back',
    (id, catalogue) => {
        const { seen, told } = playAsNext(catalogue);
        expect(seen.length > 0).toBe(catalogue.walkthrough !== undefined);
        const onPurpose = Object.keys(SAID_ON_PURPOSE[id] ?? {});
        const stepOf = (line: string) => line.slice(0, line.indexOf(':'));
        expect(told.filter(t => !onPurpose.includes(stepOf(t)))).toEqual([]);
        /* an entry no step needs any more goes */
        expect(onPurpose.filter(s => !told.some(t => stepOf(t) === s))).toEqual([]);
    },
);
