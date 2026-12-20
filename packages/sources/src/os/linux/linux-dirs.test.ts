import { describe, expect, it } from 'vitest';
import { linuxDirs } from './linux-dirs.js';

describe('Linux behind Os.dirs', () => {
    it('OSDIR-02: keeps config, data and cache under the home folder', () => {
        expect(linuxDirs.configDir('/home/user')).toBe('/home/user/.config/gameslate');
        expect(linuxDirs.dataDir('/home/user')).toBe('/home/user/.local/share/gameslate');
        expect(linuxDirs.cacheDir('/home/user')).toBe('/home/user/.cache/gameslate');
    });

    it('OSDIR-03: the runtime folder is $XDG_RUNTIME_DIR, else /run/user/<uid>', () => {
        expect(linuxDirs.runtimeDir({}, 501)).toBe('/run/user/501');
        expect(linuxDirs.runtimeDir({ XDG_RUNTIME_DIR: '/x' }, 501)).toBe('/x');
        expect(linuxDirs.runtimeDir({ XDG_RUNTIME_DIR: '/x' }, undefined)).toBe('/x');
    });

    it('OSDIR-03: never makes a uid up', () => {
        expect(() => linuxDirs.runtimeDir({}, undefined)).toThrow(/no user id/);
    });

    it('OSDIR-05: the endpoint is gameslate.sock in its own folder, GAMESLATE_SOCK overriding', () => {
        expect(linuxDirs.ipcEndpoint('/run/user/1', {})).toEqual({
            kind: 'unix-socket',
            path: '/run/user/1/gameslate/gameslate.sock',
        });
        expect(linuxDirs.ipcEndpoint('/run/user/1', { GAMESLATE_SOCK: '/s' })).toEqual({
            kind: 'unix-socket',
            path: '/s',
        });
    });

    it('OSDIR-06: a socket path may be 107 bytes and a NUL', () => {
        expect(linuxDirs.socketPathMaxBytes).toBe(108);
    });
});
