import type { GameState, ServerWsMessage, SessionEvent } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackCatalog } from './pack-views.js';
import {
    broadcastChangedViews,
    committedProgressOf,
    emitDiscreteEvents,
    type ViewsSchedule,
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
    const committed = committedProgressOf(from);
    const events: SessionEvent[] = [];
    emitDiscreteEvents(committed, { gameId: 'g', state: { ...from, ...next }, now: 1 }, e =>
        events.push(e),
    );
    return events.map(({ kind, key }) => ({ kind, key }));
}

describe('emitDiscreteEvents', () => {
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
        const committed = committedProgressOf(base);
        const events: SessionEvent[] = [];
        const { inventory: _read, ...unread } = base;
        emitDiscreteEvents(committed, { gameId: 'g', state: unread, now: 1 }, e => events.push(e));
        const back = { ...base, inventory: ['sword', 'bow'] };
        emitDiscreteEvents(committed, { gameId: 'g', state: back, now: 2 }, e => events.push(e));
        expect(events.map(e => e.key)).toEqual(['bow']);
    });

    describe('an inventory that is unread at a location change or a new game', () => {
        const { inventory: _read, ...unread } = base;
        const gains = (committed: ReturnType<typeof committedProgressOf>, inventory: string[]) => {
            const events: SessionEvent[] = [];
            const state = { ...base, inventory };
            emitDiscreteEvents(committed, { gameId: 'g', state, now: 1 }, e => events.push(e));
            return events.map(e => e.key);
        };
        it('keeps the progress before the change, so reading it again announces nothing', () => {
            const entered = committedProgressOf(unread, committedProgressOf(base));
            expect(gains(entered, ['sword'])).toEqual([]);
            expect(gains(entered, ['sword', 'bow'])).toEqual(['bow']);
        });
        it('takes the first read of a new game as its baseline, not a burst of gains', () => {
            const fresh = committedProgressOf(unread);
            expect(gains(fresh, ['sword', 'shield'])).toEqual([]);
            expect(gains(fresh, ['sword', 'shield', 'bow'])).toEqual(['bow']);
        });
    });

    it('reports each gain once: the committed progress takes it in', () => {
        const committed = committedProgressOf(base);
        const events: SessionEvent[] = [];
        const state: GameState = {
            ...base,
            inventory: ['sword', 'bow'],
            objectives: { mask: 'complete' },
        };
        const sample = { gameId: 'g', state, now: 1 };
        emitDiscreteEvents(committed, sample, e => events.push(e));
        emitDiscreteEvents(committed, sample, e => events.push(e));
        expect(events.map(e => e.kind)).toEqual(['item_gained', 'objective_completed']);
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
    const schedule: ViewsSchedule = { at: 0, timer: null };
    return { sent, broadcasts, target, schedule, setActive: (a: typeof active) => (active = a) };
}

const hearts = (n: number): GameState => ({ ...base, counters: { hearts: n } });
const NOW = 1_000_000;

describe('broadcastChangedViews', () => {
    afterEach(() => vi.useRealTimers());

    it.each<{
        name: string;
        lastSentAgoMs: number;
        changes: { hearts: number; discrete: boolean }[];
        gameChanges?: boolean;
        sentAtOnce: number[];
        sentAfterWait: number[];
    }>([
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
        h.schedule.at = NOW - lastSentAgoMs;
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
});
