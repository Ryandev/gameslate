import { describe, expect, it } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { neverReadNotice, namedRefusal, shownRefusedName } from './never-read.js';

const plugin = (hints: string[] = []): PinnedSource => ({
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: hints,
    createSession: () => null,
    pins: new Map(),
});

describe('what a refusal says', () => {
    it.each([
        ['soh‮.exe​\n', 'soh.exe'],
        ['x'.repeat(100), 'x'.repeat(64)],
        ['/home/user/secrets/firefox', 'firefox'],
        ['C:\\Users\\me\\AppData\\discord.exe', 'discord.exe'],
        ['firefox --token=abc123 /home/user/x', 'firefox'],
        ['/home/user/a b/steam --password=hunter2', 'a'],
        ['‮​', 'a program'],
        ['', 'a program'],
    ])('SETTINGS-105: the name %j is shown as %j', (hostile, shown) => {
        expect(shownRefusedName(hostile)).toBe(shown);
    });

    it('SETTINGS-105: the notice names the program once, in the core words, with no path or arguments', () => {
        const notice = neverReadNotice('/home/user/.secret/firefox --profile /home/user/p‮');
        expect(notice).toBe('Not read: firefox is never read by Mabel.');
        expect(notice).not.toContain('/');
        expect(notice).not.toContain('profile');
    });

    it('SETTINGS-105: a refused program is named only when a plugin lists it', () => {
        expect(namedRefusal(['firefox'], [plugin()])).toBeUndefined();
        expect(namedRefusal(['/x/firefox'], [plugin(['Firefox'])])).toBe('firefox');
        expect(namedRefusal(['game'], [plugin(['game'])])).toBeUndefined();
    });
});
