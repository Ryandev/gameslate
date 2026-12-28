import { describe, expect, it } from 'vitest';
import type { GameMemory, GamePlugin, PluginSession } from '@gameslate/sdk/plugin';
import type { GameState } from '@gameslate/sdk';
import { openGameSession, sessionOn, type MemoryReader } from './memory.js';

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
        const control = { off: null as { retryInMs: number } | null, declines: 0 };
        const source = {
            switchedOff: () => control.off,
            createSession: () => {
                calls.push('open');
                if (control.declines-- > 0) return null;
                control.off = null;
                return {
                    switchedOff: () => control.off,
                    poll: () => (calls.push('poll'), STATE),
                    close: () => void calls.push('close'),
                };
            },
        } as unknown as GamePlugin;
        return { calls, control, source };
    }

    it('REPORTS-53: closes the dead session and polls a new one on the same memory, its mappings read again', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(
            source,
            memory(() => void calls.push('refresh')),
        );
        expect(session?.poll()).toBe(STATE);
        control.off = { retryInMs: 0 };
        expect(session?.poll()).toBe(STATE);
        expect(calls).toEqual(['open', 'poll', 'close', 'refresh', 'open', 'poll']);
    });

    it('REPORTS-54: does nothing at all until a restart is allowed', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(source, memory());
        control.off = { retryInMs: 1 };
        for (let i = 0; i < 5; i++) expect(session?.poll()).toBeNull();
        expect(calls).toEqual(['open']);
        control.off = { retryInMs: 0 };
        expect(session?.poll()).toBe(STATE);
    });

    it('REPORTS-53: a start that fails is tried again, waiting while the plugin is off', () => {
        const { calls, control, source } = switchable();
        const session = sessionOn(source, memory());
        control.off = { retryInMs: 0 };
        control.declines = 1;
        expect(session?.poll()).toBeNull();
        control.off = { retryInMs: 1 };
        expect(session?.poll()).toBeNull();
        expect(calls).toEqual(['open', 'close', 'open']);
        control.off = null;
        expect(session?.poll()).toBe(STATE);
        session?.close();
        expect(calls).toEqual(['open', 'close', 'open', 'open', 'poll', 'close']);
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
