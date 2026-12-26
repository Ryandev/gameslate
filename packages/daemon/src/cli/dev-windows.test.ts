import { describe, expect, it } from 'vitest';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { devLoad, devPaths, networkOf, type DevWindows } from './dev-windows.js';

/* WINGAME-20: the developer build changes the list's source, the pinned check's source, the
 * settings folder and the network, and nothing else; the shipped start changes none. */

const dev: DevWindows = {
    programs: [],
    known: [],
    pluginFolder: '/work/plugins/soh',
    configDir: '/work/dev-config',
    banner: 'developer build',
};

const shipped = {
    configDir: '/home/p/.config/gameslate',
    pluginDirs: ['/app/plugins', '/home/p/plugins'],
} as DaemonPaths;

describe('WINGAME-20: what a start takes from the developer build', () => {
    it('WINGAME-20: the shipped start changes nothing', () => {
        expect(devLoad()).toEqual({});
        expect(networkOf(true, false)).toEqual({ saved: true, fixed: false });
        expect(devPaths(shipped)).toBe(shipped);
    });

    it('WINGAME-20: the developer start has its own settings folder and only its one plugin folder, and says so', () => {
        const said: string[] = [];
        const warn = console.warn;
        console.warn = (line: string) => void said.push(line);
        try {
            const paths = devPaths(shipped, dev);
            expect(paths.configDir).toBe('/work/dev-config');
            expect(paths.pluginDirs).toEqual(['/work/plugins']);
        } finally {
            console.warn = warn;
        }
        expect(said).toEqual(['developer build']);
        expect(devLoad(dev)).toEqual({ known: [], only: '/work/plugins/soh' });
    });

    it('WINGAME-20: the developer start never lets other devices connect, whatever was saved or set', () => {
        expect(networkOf(true, true, dev)).toEqual({
            saved: false,
            fixed: false,
            loopbackOnly: true,
        });
    });
});
