import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@gameslate/sdk';
import type { WindowsProgram } from '../attach/windows-programs.js';
import { readsOnWindows } from './plugin-view.js';

const manifest = (id: string, kinds: Array<'program' | 'image' | undefined>) =>
    ({
        id,
        games: [{ id: 'g', builds: kinds.map((kind, i) => ({ id: `b${i}`, name: 'x', kind })) }],
    }) as unknown as PluginManifest;
const listed = (pluginId: string) => [{ pluginId }] as unknown as WindowsProgram[];

describe('readsOnWindows (FIRSTRUN-32)', () => {
    it('is true for a game read inside an emulator, or one with no kind said (contract 4)', () => {
        expect(readsOnWindows(manifest('ps1', ['image']), [])).toBe(true);
        expect(readsOnWindows(manifest('old', [undefined]), [])).toBe(true);
    });

    it('is true for a plugin the core lists a Windows program for, and only that plugin', () => {
        expect(readsOnWindows(manifest('port', ['program']), listed('port'))).toBe(true);
        expect(readsOnWindows(manifest('port', ['program']), listed('other'))).toBe(false);
    });

    it('is false for a plugin of native programs with none listed', () => {
        expect(readsOnWindows(manifest('port', ['program', 'program']), [])).toBe(false);
    });
});
