import { describe, expect, it } from 'vitest';
import { windowsDirs } from './windows-dirs.js';

describe('Windows behind Os.dirs', () => {
    it('OSDIR-02: keeps config, data and cache where the installer put them', () => {
        expect(windowsDirs.configDir('/home/user')).toBe('/home/user/.config/gameslate');
        expect(windowsDirs.dataDir('/home/user')).toBe('/home/user/.local/share/gameslate');
        expect(windowsDirs.cacheDir('/home/user')).toBe('/home/user/.cache/gameslate');
    });

    it('OSDIR-03: has no runtime folder, with or without a uid or XDG_RUNTIME_DIR', () => {
        expect(windowsDirs.runtimeDir({}, undefined)).toBeNull();
        expect(windowsDirs.runtimeDir({ XDG_RUNTIME_DIR: '/x' }, 1000)).toBeNull();
    });

    it('OSDIR-05: has no endpoint, and says why, even when GAMESLATE_SOCK is set', () => {
        for (const env of [{}, { GAMESLATE_SOCK: '/s' }]) {
            expect(windowsDirs.ipcEndpoint(null, env)).toEqual({
                kind: 'none',
                why: expect.stringMatching(/launch wrappers are Linux only/),
            });
        }
        expect(windowsDirs.socketPathMaxBytes).toBeNull();
    });
});
