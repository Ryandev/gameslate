import type { GameState, ObjectiveMeta, ServerWsMessage, SessionEvent } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TickPace } from '../attach/tick-pace.js';
import type { PackCatalog } from './pack-views.js';
import {
    broadcastChangedViews,
    committedProgressOf,
    confirmedSample,
    emitDiscreteEvents,
    SampleGate,
    STATE_ONLY,
    unsentViewsSchedule,
    type ObjectiveRules,
    type ViewsTarget,
} from './views.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'clock_town',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 0 },
    inventory: ['sword'],
    objectives: { mask: 'incomplete' },
    flags: {},
};

function eventsFor(
    next: Partial<GameState>,
    from: GameState = base,
): Pick<SessionEvent, 'kind' | 'key'>[] {
    const committed = committedProgressOf(from, undefined, STATE_ONLY);
    const events: SessionEvent[] = [];
    emitDiscreteEvents(
        committed,
        { gameId: 'g', state: { ...from, ...next }, now: 1, rules: STATE_ONLY },
        e => events.push(e),
    );
    return events.map(({ kind, key }) => ({ kind, key }));
}

describe('confirmedSample', () => {
    const prev: GameState = { ...base, variant: 'rando' };
    const next: GameState = {
        ...base,
        variant: 'plain',
        inventory: ['sword', 'bow'],
        inventoryUnread: [],
        objectives: { mask: 'complete' },
    };
    const moved: GameState = { ...next, locationId: 'termina' };
    const prevUnread = { ...prev, inventoryUnread: ['bow'] };
    const held = {
        ...next,
        variant: 'rando',
        inventory: ['sword'],
        inventoryUnread: undefined,
        objectives: base.objectives,
    };
    it.each<{
        name: string;
        from: GameState | null;
        sample: GameState;
        confirmed: boolean;
        out: GameState;
    }>([
        {
            name: 'the first sample of a game is taken as read',
            from: null,
            sample: next,
            confirmed: false,
            out: next,
        },
        {
            name: 'a confirmed sample is taken as read',
            from: prev,
            sample: next,
            confirmed: true,
            out: next,
        },
        {
            name: 'entering a location holds only the variant',
            from: prev,
            sample: moved,
            confirmed: false,
            out: { ...moved, variant: 'rando' },
        },
        {
            name: 'within a location all discrete progress is held',
            from: prev,
            sample: next,
            confirmed: false,
            out: held,
        },
        {
            name: 'an unread list is held with the inventory, never paired with the next one',
            from: prevUnread,
            sample: next,
            confirmed: false,
            out: { ...held, inventoryUnread: ['bow'] },
        },
    ])('$name', ({ from, sample, confirmed, out }) => {
        expect(confirmedSample(from, sample, confirmed)).toEqual(out);
    });
});

/* A held variant (none: a plain run) on entering a rando save seeds the emerald complete; two
 * entries before the variant is confirmed must still undo the seed, finished key included, or a
 * later plain read of the emerald would be taken as seen. */
describe('SampleGate', () => {
    const emerald: ObjectiveMeta = {
        id: 'emerald',
        label: 'E',
        completedByItems: ['kokiri_emerald'],
    };
    const objectives = new Map([[emerald.id, emerald]]);
    const plain: ObjectiveRules = { objectives, shuffling: 'plain' };
    const shuffled: ObjectiveRules = { objectives, shuffling: 'shuffled' };
    it('confirms a change to the unread items over two samples, as the inventory', () => {
        const gate = new SampleGate();
        const read: GameState = { ...base, inventoryUnread: ['bow'] };
        const lifted: GameState = { ...base, inventory: ['sword', 'bow'], inventoryUnread: [] };
        const first = gate.admit(gate.admit(null, read), read);
        const torn = gate.admit(first, lifted);
        expect([torn.inventory, torn.inventoryUnread]).toEqual([['sword'], ['bow']]);
        expect(gate.admit(torn, lifted)).toEqual(lifted);
    });

    it('holds a sample whose only change is its unread items', () => {
        const gate = new SampleGate();
        const read: GameState = { ...base, inventoryUnread: [] };
        const first = gate.admit(gate.admit(null, read), read);
        const sample = gate.admit(first, { ...read, inventoryUnread: ['bow'] });
        expect(sample.inventoryUnread).toEqual([]);
    });

    it('undoes what a held variant seeded across two entries', () => {
        const gate = new SampleGate();
        const start: GameState = { ...base, objectives: {} };
        const loaded: GameState = {
            ...start,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['kokiri_emerald'],
        };
        const moved: GameState = {
            ...loaded,
            locationId: 'woods',
            inventory: ['kokiri_emerald', 'bow'],
        };
        let committed = gate.enter(gate.admit(null, start), undefined, plain);
        const first = gate.admit(gate.admit(start, start), loaded);
        committed = gate.enter(first, committed, plain);
        expect(committed.finished.has('emerald:complete')).toBe(true);
        const second = gate.admit(first, moved);
        committed = gate.enter(second, committed, plain);
        committed = gate.settle(committed, gate.admit(second, moved), shuffled);
        expect(committed.objectives).toEqual({ emerald: 'incomplete' });
        expect([...committed.finished]).toEqual([]);
        expect(committed.inventory).toEqual(new Set(['kokiri_emerald', 'bow']));
    });

    /* Regression: the baseline was patched back to before the first entry for what the variant
     * decides, so it no longer matched the inventory the first entry read (the emerald set back
     * to incomplete though held), or a status the game reported there that wins over items: read
     * again, each was announced. Replaying the entries under the confirmed variant keeps both. */
    it.each<{ name: string; loaded: Partial<GameState>; confirmed: ObjectiveRules }>([
        {
            name: 'a plain run to another plain variant, the item read at the first entry',
            loaded: { variant: 'v2', inventory: ['sword', 'kokiri_emerald'] },
            confirmed: plain,
        },
        {
            name: 'a status the game reported at the first entry',
            loaded: { variant: 'rando', objectives: { emerald: 'complete' } },
            confirmed: shuffled,
        },
    ])('$name: two held entries, read again, announce nothing', ({ loaded, confirmed }) => {
        const gate = new SampleGate();
        const start: GameState = { ...base, objectives: {} };
        const entered: GameState = { ...start, locationId: 'termina', ...loaded };
        const { inventory: _unread, ...menu } = { ...entered, locationId: 'menu', objectives: {} };
        const menuRead: GameState = { ...entered, locationId: 'menu' };
        let committed = gate.enter(gate.admit(null, start), undefined, plain);
        const first = gate.admit(gate.admit(start, start), entered);
        committed = gate.enter(first, committed, plain);
        const second = gate.admit(first, menu);
        committed = gate.enter(second, committed, plain);
        const confirmedMenu = gate.admit(second, menu);
        committed = gate.settle(committed, confirmedMenu, confirmed);
        const events: SessionEvent[] = [];
        const held = gate.admit(confirmedMenu, menuRead);
        for (const state of [held, gate.admit(held, menuRead)]) {
            committed = gate.settle(committed, state, confirmed);
            emitDiscreteEvents(committed, { gameId: 'g', state, now: 0, rules: confirmed }, e =>
                events.push(e),
            );
        }
        expect(events.map(e => e.kind)).toEqual([]);
    });

    /* Regression: a second entry read on the held variant (a torn read) dropped the pending
     * entry, so the real load's variant, confirmed after, was judged against the baseline the
     * held variant had seeded, and the emerald's real completion went unannounced. */
    it('a torn second entry on the held variant keeps the pending entry', () => {
        const gate = new SampleGate();
        const rulesOf = (state: GameState) => (state.variant === 'rando' ? shuffled : plain);
        const start: GameState = { ...base, objectives: {} };
        const loaded: GameState = {
            ...start,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['sword', 'kokiri_emerald'],
        };
        const { variant: _torn, ...torn } = { ...loaded, locationId: 'woods' };
        const woods: GameState = { ...loaded, locationId: 'woods' };
        const reported: GameState = { ...woods, objectives: { emerald: 'complete' } };
        let committed = gate.enter(gate.admit(null, start), undefined, plain);
        let prev = gate.admit(start, start);
        for (const entry of [loaded, torn]) {
            prev = gate.admit(prev, entry);
            committed = gate.enter(prev, committed, rulesOf(prev));
        }
        const events: SessionEvent[] = [];
        for (const next of [woods, woods, reported, reported, reported]) {
            prev = gate.admit(prev, next);
            const rules = rulesOf(prev);
            committed = gate.settle(committed, prev, rules);
            emitDiscreteEvents(committed, { gameId: 'g', state: prev, now: 0, rules }, e =>
                events.push(e),
            );
        }
        expect(events.map(e => e.kind)).toEqual(['objective_completed']);
    });
});

describe('emitDiscreteEvents', () => {
    /* Regression: the session remembered every finished id, and Perfect Dark names objectives by
     * position (obj_0 in every mission), so after the first mission none was announced again. */
    it("announces an id the game reports each time it finishes, whatever an earlier location's did", () => {
        const done = { ...base, objectives: { obj_0: 'complete' as const } };
        const mission1 = committedProgressOf(done, undefined, STATE_ONLY);
        const mission2State = {
            ...base,
            locationId: 'mission_2',
            objectives: { obj_0: 'incomplete' as const },
        };
        const mission2 = committedProgressOf(mission2State, mission1, STATE_ONLY);
        const events: SessionEvent[] = [];
        const state = { ...mission2State, objectives: { obj_0: 'complete' as const } };
        emitDiscreteEvents(mission2, { gameId: 'g', state, now: 1, rules: STATE_ONLY }, e =>
            events.push(e),
        );
        expect(events.map(({ kind, key }) => ({ kind, key }))).toEqual([
            { kind: 'objective_completed', key: 'obj_0' },
        ]);
    });

    it.each<[string, Partial<GameState>, Pick<SessionEvent, 'kind' | 'key'>[]]>([
        ['nothing new', {}, []],
        ['an item gained', { inventory: ['sword', 'bow'] }, [{ kind: 'item_gained', key: 'bow' }]],
        ['an item lost', { inventory: [] }, []],
        [
            'an objective completed',
            { objectives: { mask: 'complete' } },
            [{ kind: 'objective_completed', key: 'mask' }],
        ],
        [
            'an objective failed',
            { objectives: { mask: 'failed' } },
            [{ kind: 'objective_failed', key: 'mask' }],
        ],
        [
            'an objective added, not finished',
            { objectives: { mask: 'incomplete', song: 'incomplete' } },
            [],
        ],
    ])('%s', (_name, next, expected) => {
        expect(eventsFor(next)).toEqual(expected);
    });

    const finished: GameState = { ...base, objectives: { mask: 'complete' } };
    it.each<[string, GameState['objectives'], Pick<SessionEvent, 'kind' | 'key'>[]]>([
        ['a finished objective undone', { mask: 'incomplete' }, []],
        [
            'a finished objective failed',
            { mask: 'failed' },
            [{ kind: 'objective_failed', key: 'mask' }],
        ],
    ])('from complete: %s', (_name, objectives, expected) => {
        expect(eventsFor({ objectives }, finished)).toEqual(expected);
    });

    it("gains nothing while the inventory isn't read, and doesn't re-announce it once read again", () => {
        const committed = committedProgressOf(base, undefined, STATE_ONLY);
        const events: SessionEvent[] = [];
        const { inventory: _read, ...unread } = base;
        emitDiscreteEvents(
            committed,
            { gameId: 'g', state: unread, now: 1, rules: STATE_ONLY },
            e => events.push(e),
        );
        const back = { ...base, inventory: ['sword', 'bow'] };
        emitDiscreteEvents(committed, { gameId: 'g', state: back, now: 2, rules: STATE_ONLY }, e =>
            events.push(e),
        );
        expect(events.map(e => e.key)).toEqual(['bow']);
    });

    describe('an inventory that is unread at a location change or a new game', () => {
        const { inventory: _read, ...unread } = base;
        const gains = (committed: ReturnType<typeof committedProgressOf>, inventory: string[]) => {
            const events: SessionEvent[] = [];
            const state = { ...base, inventory };
            emitDiscreteEvents(committed, { gameId: 'g', state, now: 1, rules: STATE_ONLY }, e =>
                events.push(e),
            );
            return events.map(e => e.key);
        };
        it('keeps the progress before the change, so reading it again announces nothing', () => {
            const entered = committedProgressOf(
                unread,
                committedProgressOf(base, undefined, STATE_ONLY),
                STATE_ONLY,
            );
            expect(gains(entered, ['sword'])).toEqual([]);
            expect(gains(entered, ['sword', 'bow'])).toEqual(['bow']);
        });
        it('takes the first read of a new game as its baseline, not a burst of gains', () => {
            const fresh = committedProgressOf(unread, undefined, STATE_ONLY);
            expect(gains(fresh, ['sword', 'shield'])).toEqual([]);
            expect(gains(fresh, ['sword', 'shield', 'bow'])).toEqual(['bow']);
        });
    });

    it('reports each gain once: the committed progress takes it in', () => {
        const committed = committedProgressOf(base, undefined, STATE_ONLY);
        const events: SessionEvent[] = [];
        const state: GameState = {
            ...base,
            inventory: ['sword', 'bow'],
            objectives: { mask: 'complete' },
        };
        const sample = { gameId: 'g', state, now: 1, rules: STATE_ONLY };
        emitDiscreteEvents(committed, sample, e => events.push(e));
        emitDiscreteEvents(committed, sample, e => events.push(e));
        expect(events.map(e => e.kind)).toEqual(['item_gained', 'objective_completed']);
    });
});

/* Objectives the manifest's items decide (a Zelda spiritual stone): the decoder reports none, so
 * the diff reads them as the Missions panel does. Regression: the diff read only
 * state.objectives, so gaining the emerald announced nothing. */
describe('emitDiscreteEvents and item-decided objectives', () => {
    const emerald: ObjectiveMeta = {
        id: 'emerald',
        label: 'Get the emerald',
        completedByItems: ['kokiri_emerald'],
    };
    const rules: ObjectiveRules = {
        objectives: new Map([[emerald.id, emerald]]),
        shuffling: 'plain',
    };
    const zelda: GameState = { ...base, inventory: ['sword'], objectives: {} };
    const { inventory: _read, ...unread } = zelda;
    const run = (from: GameState, states: GameState[], r: ObjectiveRules = rules) => {
        const committed = committedProgressOf(from, undefined, r);
        const events: SessionEvent[] = [];
        for (const [i, state] of states.entries())
            emitDiscreteEvents(committed, { gameId: 'g', state, now: i, rules: r }, e =>
                events.push(e),
            );
        return events.filter(e => e.kind !== 'item_gained').map(({ kind, key }) => ({ kind, key }));
    };
    const gained = { ...zelda, inventory: ['sword', 'kokiri_emerald'] };

    it('gaining its item completes it', () => {
        expect(run(zelda, [gained])).toEqual([{ kind: 'objective_completed', key: 'emerald' }]);
    });

    it('an unread inventory is unknown: no event, and it keeps the last known', () => {
        expect(run(zelda, [unread, gained])).toEqual([
            { kind: 'objective_completed', key: 'emerald' },
        ]);
        expect(run(gained, [unread, gained])).toEqual([]);
    });

    it('a location entered with the inventory unread keeps the last known status', () => {
        const entered = committedProgressOf(
            unread,
            committedProgressOf(zelda, undefined, rules),
            rules,
        );
        const events: SessionEvent[] = [];
        emitDiscreteEvents(entered, { gameId: 'g', state: gained, now: 1, rules }, e =>
            events.push(e),
        );
        expect(events.filter(e => e.kind === 'objective_completed').map(e => e.key)).toEqual([
            'emerald',
        ]);
    });

    /* Regression: an objective whose item was lost and found again was announced again */
    it('an objective announced once is not announced again this session', () => {
        const lost = { ...zelda, inventory: ['sword'] };
        expect(run(zelda, [gained, lost, gained])).toEqual([
            { kind: 'objective_completed', key: 'emerald' },
        ]);
        /* complete at the baseline counts as seen */
        expect(run(gained, [lost, gained])).toEqual([]);
    });

    it('the first read of a new game is its baseline, not news', () => {
        expect(run(unread, [gained])).toEqual([]);
    });

    it('while shuffling is unknown, a held item announces nothing', () => {
        expect(run(zelda, [gained], { ...rules, shuffling: 'unknown' })).toEqual([]);
    });
});

/* An objective only flags decide (a Doom map's exit) reads unknown while its flags aren't streamed
 * (another map, a demo): the kept progress records nothing, as for an unread inventory. */
describe('emitDiscreteEvents and flag-decided objectives', () => {
    const exit: ObjectiveMeta = {
        id: 'e1m1.exit',
        label: 'Reach the exit',
        completedByFlags: ['e1m1.finished'],
    };
    const rules: ObjectiveRules = { objectives: new Map([[exit.id, exit]]), shuffling: 'plain' };
    const elsewhere: GameState = { ...base, locationId: 'e2m1', objectives: {}, flags: {} };
    const onMap = (finished: boolean): GameState => ({
        ...base,
        locationId: 'e1m1',
        objectives: {},
        flags: { 'e1m1.finished': finished },
    });
    const events = (from: GameState, states: GameState[]) => {
        const committed = committedProgressOf(from, undefined, rules);
        const out: SessionEvent[] = [];
        for (const [i, state] of states.entries())
            emitDiscreteEvents(committed, { gameId: 'g', state, now: i, rules }, e => out.push(e));
        return { committed, kinds: out.filter(e => e.kind !== 'item_gained').map(e => e.kind) };
    };

    it('MISSIONS-25: records nothing for an objective whose flags are not streamed', () => {
        expect(events(elsewhere, []).committed.objectives).toEqual({});
    });

    it('MISSIONS-25: the first time its flags are read, finished, is a baseline, not news', () => {
        expect(events(elsewhere, [onMap(true)]).kinds).toEqual([]);
    });

    it('MISSIONS-25: finishing the map from an unfinished read is announced once', () => {
        expect(events(onMap(false), [onMap(true), onMap(true)]).kinds).toEqual([
            'objective_completed',
        ]);
    });

    it('MISSIONS-25: leaving the map keeps what was known of it', () => {
        const { committed, kinds } = events(onMap(false), [elsewhere]);
        expect(committed.objectives).toEqual({ 'e1m1.exit': 'incomplete' });
        expect(kinds).toEqual([]);
    });
});

/* A stub catalogue that answers every state, so the test sees exactly when a send happens. */
function viewsHarness(active: { gameId: string; state: GameState } | null) {
    const sent: { gameId: string; hearts: number | undefined }[] = [];
    const packs = {
        changedViewsMessage: (gameId: string, state: GameState) => {
            sent.push({ gameId, hearts: state.counters?.hearts });
            return { type: 'pack:views', gameId, views: {} };
        },
    } as unknown as PackCatalog;
    const broadcasts: ServerWsMessage[] = [];
    const target: ViewsTarget = {
        packs: () => packs,
        stateOf: gameId => (active?.gameId === gameId ? active.state : null),
        broadcast: msg => broadcasts.push(msg),
    };
    const schedule = unsentViewsSchedule();
    return { sent, broadcasts, target, schedule, setActive: (a: typeof active) => (active = a) };
}

const hearts = (n: number): GameState => ({ ...base, counters: { hearts: n } });
const NOW = 1_000_000;

describe('broadcastChangedViews', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, a live
     * change just after a send recomputed the views at once. Here the wall clock moves 10 s a
     * reading and the monotonic one a millisecond. */
    it('spaces live sends on a clock the wall clock stepping does not move', () => {
        let wall = Date.now();
        let monotonic = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        const h = viewsHarness({ gameId: 'g', state: hearts(9) });
        const change = (n: number, discrete: boolean) =>
            broadcastChangedViews(h.schedule, h.target, {
                gameId: 'g',
                state: hearts(n),
                discrete,
            });
        try {
            change(1, true);
            change(2, false);
            expect(h.sent.map(s => s.hearts)).toEqual([1]);
        } finally {
            if (h.schedule.timer) clearTimeout(h.schedule.timer);
        }
    });

    it.each<{
        name: string;
        /** undefined: nothing sent yet (the schedule as the daemon starts it) */
        lastSentAgoMs?: number;
        changes: { hearts: number; discrete: boolean }[];
        gameChanges?: boolean;
        sentAtOnce: number[];
        sentAfterWait: number[];
    }>([
        {
            /* the monotonic clock is near 0 as the daemon starts: a first send isn't held */
            name: 'a live change before any send sends at once',
            changes: [{ hearts: 1, discrete: false }],
            sentAtOnce: [1],
            sentAfterWait: [1],
        },
        {
            name: 'a discrete change sends at once, even just after a send',
            lastSentAgoMs: 100,
            changes: [{ hearts: 1, discrete: true }],
            sentAtOnce: [1],
            sentAfterWait: [1],
        },
        {
            name: 'a live change inside 500 ms waits, then sends the latest state',
            lastSentAgoMs: 100,
            changes: [{ hearts: 1, discrete: false }],
            sentAtOnce: [],
            sentAfterWait: [9],
        },
        {
            name: 'a live change 500 ms after the last send sends at once',
            lastSentAgoMs: 500,
            changes: [{ hearts: 1, discrete: false }],
            sentAtOnce: [1],
            sentAfterWait: [1],
        },
        {
            name: 'live changes inside the window leave one timer, one send',
            lastSentAgoMs: 100,
            changes: [
                { hearts: 1, discrete: false },
                { hearts: 2, discrete: false },
            ],
            sentAtOnce: [],
            sentAfterWait: [9],
        },
        {
            name: 'a discrete change cancels the pending live send',
            lastSentAgoMs: 100,
            changes: [
                { hearts: 1, discrete: false },
                { hearts: 2, discrete: true },
            ],
            sentAtOnce: [2],
            sentAfterWait: [2],
        },
        {
            name: 'a pending send for a game that has stopped sends nothing',
            lastSentAgoMs: 100,
            changes: [{ hearts: 1, discrete: false }],
            gameChanges: true,
            sentAtOnce: [],
            sentAfterWait: [],
        },
    ])('$name', ({ lastSentAgoMs, changes, gameChanges, sentAtOnce, sentAfterWait }) => {
        vi.useFakeTimers({ now: NOW });
        const h = viewsHarness({ gameId: 'g', state: hearts(9) });
        if (lastSentAgoMs !== undefined) h.schedule.at = performance.now() - lastSentAgoMs;
        for (const c of changes) {
            broadcastChangedViews(h.schedule, h.target, {
                gameId: 'g',
                state: hearts(c.hearts),
                discrete: c.discrete,
            });
        }
        expect(h.sent.map(s => s.hearts)).toEqual(sentAtOnce);
        if (gameChanges) h.setActive({ gameId: 'other', state: hearts(9) });
        vi.advanceTimersByTime(399);
        expect(h.sent.map(s => s.hearts)).toEqual(sentAtOnce);
        vi.advanceTimersByTime(1);
        expect(h.sent.map(s => s.hearts)).toEqual(sentAfterWait);
        expect(h.broadcasts).toHaveLength(sentAfterWait.length);
        expect(vi.getTimerCount()).toBe(0);
    });

    /* a game whose every state changes, five a second, for a while; working out its views takes `viewsMs`, which
     * passes on both clocks. What was sent, when, and how long it all took */
    const play = (viewsMs: number, states: number, isDiscrete = (_nth: number) => true) => {
        vi.useFakeTimers({ now: NOW });
        let spent = 0;
        const clock = { now: () => performance.now() + spent, worked: () => spent };
        const rig = viewsHarness(null);
        const schedule = unsentViewsSchedule(new TickPace(clock));
        const sentAt: number[] = [];
        const target: ViewsTarget = {
            ...rig.target,
            packs: () =>
                ({
                    changedViewsMessage: (gameId: string, state: GameState) => {
                        sentAt.push(clock.now());
                        spent += viewsMs;
                        return rig.target.packs().changedViewsMessage(gameId, state);
                    },
                }) as unknown as PackCatalog,
        };
        const startedAt = clock.now();
        const changedAt: number[] = [];
        for (let nth = 1; nth <= states; nth++) {
            /* the thread was held for what was worked: the game's next state is due by the same clock */
            const due = startedAt + nth * 200;
            while (clock.now() < due) vi.advanceTimersByTime(1);
            const state = hearts(nth);
            rig.setActive({ gameId: 'g', state });
            changedAt.push(clock.now());
            broadcastChangedViews(schedule, target, {
                gameId: 'g',
                state,
                discrete: isDiscrete(nth),
            });
        }
        const tookMs = clock.now() - startedAt;
        const workedMs = spent;
        vi.advanceTimersByTime(5_000);
        expect(vi.getTimerCount()).toBe(0);
        return { sent: rig.sent.map(one => one.hearts), sentAt, changedAt, tookMs, workedMs };
    };

    it('REPORTS-66: a place that changes at every state, 240 ms of views each, takes half of the time at most, and the last one arrives', () => {
        const { sent, tookMs, workedMs } = play(240, 300);
        expect(tookMs).toBeGreaterThanOrEqual(60_000);
        expect(workedMs).toBeGreaterThan(tookMs / 3);
        expect(workedMs).toBeLessThanOrEqual(tookMs / 2 + 240);
        expect(sent.at(-1)).toBe(300);
    });

    it('REPORTS-66: an ordinary change of place, 5 ms of views, still goes at once, each one', () => {
        const { sent, sentAt, changedAt } = play(5, 20);
        expect(sent).toEqual(Array.from({ length: 20 }, (_, nth) => nth + 1));
        expect(sentAt).toEqual(changedAt);
    });

    it('REPORTS-66: a change of place within the rest waits for its end, not for the send of a live change', () => {
        /* the first rests until 480 ms, the live change at 400 would go at 500 */
        const { sent, sentAt, changedAt } = play(240, 3, nth => nth !== 2);
        expect(sent[0]).toBe(1);
        expect(sent.at(-1)).toBe(3);
        expect((sentAt[1] ?? 0) - (changedAt[0] ?? 0)).toBeGreaterThanOrEqual(480);
        expect((sentAt[1] ?? 0) - (changedAt[0] ?? 0)).toBeLessThan(482);
    });
});
