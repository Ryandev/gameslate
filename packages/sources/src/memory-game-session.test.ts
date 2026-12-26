import { describe, expect, it } from 'vitest';
import type { GameMemory, GamePlugin, PluginSession } from '@gameslate/sdk/plugin';
import { openGameSession, type MemoryReader } from './memory.js';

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
