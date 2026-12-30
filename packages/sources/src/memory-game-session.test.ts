import { describe, expect, it } from 'vitest';
import type { GameMemory, GamePlugin, PluginSession } from '@mabelguide/sdk/plugin';
import type { GameState } from '@mabelguide/sdk';
import {
    openGameSession,
    FIRST_REOPEN_GAP_MS,
    MAX_REOPEN_GAP_MS,
    sessionOn,
    type MemoryReader,
} from './memory.js';

/* WINGAME-19: a PC game's plugin is given no command line, and the OS is not asked for one. */

function reader(closed: string[]): MemoryReader {
    const refuse = () => {
        throw new Error('not asked');
    };
    return {
        pid: 9,
        exePath: 'C:\\Games\\a.exe',
        isPie: true,
        symbols: new Map(),
        buildId: 'b',
        moduleBase: 0x1000n,
        read: () => null,
        isValidRange: () => true,
        resolveSymbol: () => null,
        refreshMappings: () => undefined,
        imageRegions: refuse,
        findModule: refuse,
        readableRegions: refuse,
        sharedReadableRegions: refuse,
        running: () => true,
        close: () => void closed.push('reader'),
    };
}

function plugin(seen: GameMemory[], session: PluginSession | null, closed: string[]): GamePlugin {
    return {
        createSession: (memory: GameMemory) => {
            seen.push(memory);
            return session
                ? { poll: () => session.poll(), close: () => void closed.push('session') }
                : null;
        },
    } as unknown as GamePlugin;
}

describe('WINGAME-19: a PC game session has no command line', () => {
    it('WINGAME-19: the plugin sees an empty command line and the reader closes after the session', () => {
        const closed: string[] = [];
        const seen: GameMemory[] = [];
        const started = openGameSession(
            plugin(seen, { poll: () => null, close: () => undefined }, closed),
            reader(closed),
        );
        expect(seen[0]?.commandLine).toEqual([]);
        started?.close();
        expect(closed).toEqual(['session', 'reader']);
    });

    it('WINGAME-19: a plugin that declines to start leaves the reader closed', () => {
        const closed: string[] = [];
        expect(openGameSession(plugin([], null, closed), reader(closed))).toBeNull();
        expect(closed).toEqual(['reader']);
    });
});

describe('REPORTS-53, 54: a session whose plugin the sandbox switched off', () => {
    const STATE = { locationId: 'a' } as GameState;
    const memory = (refreshMappings = () => {}) => ({ refreshMappings }) as unknown as GameMemory;

    /* a plugin whose sessions are dead once `off` is set after they opened */
    function switchable() {
        const calls: string[] = [];
        const control = { off: null as { retryInMs: number } | null, declines: 0, ms: 0 };
        const source = {
            switchedOff: () => control.off,
            createSession: () => {
                calls.push('open');
                if (control.declines-- > 0) return null;
                control.off = null;
                return {
                    switchedOff: () => control.off,
                    poll: () => {
                        calls.push(control.off ? 'poll-dead' : 'poll');
                        return control.off ? null : STATE;
                    },
                    close: () => void calls.push('close'),
                };
            },
        } as unknown as GamePlugin;
        return { calls, control, source, now: () => control.ms };
    }

    /* what a poll gave, or the words of what it threw */
    const answerOf = (poll: () => unknown): unknown => {
        try {
            return poll();
        } catch (e) {
            return String(e);
        }
    };

    it('REPORTS-53: closes the dead session and polls a new one on the same memory, its mappings read again', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(
            source,
            memory(() => void calls.push('refresh')),
        );
        expect(session?.poll()).toBe(STATE);
        control.off = { retryInMs: 0 };
        expect(session?.poll()).toBe(STATE);
        expect(calls).toEqual(['open', 'poll', 'poll-dead', 'close', 'refresh', 'open', 'poll']);
    });

    it('REPORTS-54: only asks the dead session, which reads nothing, until a restart is allowed', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(source, memory());
        control.off = { retryInMs: 1 };
        for (let i = 0; i < 2; i++) expect(session?.poll()).toBeNull();
        expect(calls).toEqual(['open', 'poll-dead', 'poll-dead']);
        control.off = { retryInMs: 0 };
        expect(session?.poll()).toBe(STATE);
    });

    it('REPORTS-54: a start that fails is tried again after a gap, not at every poll, and not while the plugin is off', () => {
        const { calls, control, source, now } = switchable();
        const session = sessionOn(
            source,
            memory(() => void calls.push('refresh')),
            now,
        );
        control.off = { retryInMs: 0 };
        control.declines = 2;
        const opened = () => calls.filter(c => c === 'open').length;
        expect(session?.poll()).toBeNull();
        expect(opened()).toBe(2);
        control.off = null;
        const before = calls.length;
        control.ms += FIRST_REOPEN_GAP_MS - 1;
        for (let i = 0; i < 5; i++) expect(session?.poll()).toBeNull();
        expect(calls).toHaveLength(before);
        control.ms += 1;
        expect(session?.poll()).toBeNull();
        expect(opened()).toBe(3);
        control.ms += 2 * FIRST_REOPEN_GAP_MS;
        control.off = { retryInMs: 1 };
        expect(session?.poll()).toBeNull();
        expect(opened()).toBe(3);
        control.off = null;
        expect(session?.poll()).toBe(STATE);
        session?.close();
        expect(calls.filter(c => c === 'close')).toHaveLength(2);
    });

    it.each(['declines', 'throws'] as const)(
        'REPORTS-54: a plugin that %s at every reopen is asked at gaps that double to a cap',
        how => {
            const { calls, control, source, now } = switchable();
            const session = sessionOn(
                {
                    ...source,
                    createSession: m => {
                        const opened = source.createSession(m);
                        if (opened === null && how === 'throws') throw new Error('no');
                        return opened;
                    },
                },
                memory(),
                now,
            );
            control.off = { retryInMs: 0 };
            control.declines = Infinity;
            const at: number[] = [];
            const answers = new Set<unknown>();
            for (; control.ms < 10 * MAX_REOPEN_GAP_MS; control.ms += 200) {
                const before = calls.length;
                answers.add(answerOf(() => session?.poll()));
                control.off = null;
                if (calls.length > before) at.push(control.ms);
            }
            expect(answers).toEqual(new Set(how === 'throws' ? ['Error: no', null] : [null]));
            const gaps = at.slice(1).map((t, i) => t - (at[i] ?? 0));
            expect(gaps.slice(0, 4)).toEqual([1, 2, 4, 8].map(n => n * FIRST_REOPEN_GAP_MS));
            expect(new Set(gaps.slice(6))).toEqual(new Set([MAX_REOPEN_GAP_MS]));
        },
    );

    it('REPORTS-53: a poll after the close opens nothing', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(source, memory());
        control.off = { retryInMs: 0 };
        session?.close();
        expect(session?.poll()).toBeNull();
        expect(calls).toEqual(['open', 'close']);
    });

    it('REPORTS-53: mappings that cannot be read again do not end the reading', () => {
        const { control, source } = switchable();
        const session = sessionOn(
            source,
            memory(() => {
                throw new Error('EIO');
            }),
        );
        control.off = { retryInMs: 0 };
        expect(session?.poll()).toBe(STATE);
    });
});
